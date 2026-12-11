import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCalendarInput, runCalendar } from '../src/google_calendar/api.js';
import { tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const READ = 'https://www.googleapis.com/auth/calendar.readonly';
const WRITE = 'https://www.googleapis.com/auth/calendar.events';
const START = '2026-05-01T10:00:00+09:00';
const END = '2026-05-01T11:00:00+09:00';
const secret = 'SECRET-PROVIDER-BODY';
const run = async (toolId, input, ...handlers) => {
  const fetcher = scriptedFetcher(...handlers);
  const parsed = parseCalendarInput(toolId, input);
  assert.ok(parsed, `${toolId} input should be valid`);
  return {
    result: await runCalendar(toolId, parsed.input, 'tok', fetcher),
    fetcher,
  };
};
const schemaOf = (id) => tools.find((tool) => tool.id === id).outputSchema;
const rawEvent = {
  id: 'ev1',
  status: 'confirmed',
  summary: 'Lunch',
  start: { dateTime: START },
  end: { dateTime: END },
  attendees: [{ email: 'a@example.com', responseStatus: 'accepted' }],
};

// One valid input per tool, with the reply that makes it succeed and whether a 404 is no_data.
const CASES = {
  'google_calendar.list_calendars': [{}, { items: [{ id: 'primary' }] }, false],
  'google_calendar.list_events': [{}, { items: [rawEvent] }, true],
  'google_calendar.get_event': [{ event_id: 'ev1' }, rawEvent, true],
  'google_calendar.free_busy': [
    { time_min: START, time_max: END },
    { calendars: { primary: { busy: [{ start: START, end: END }] } } },
    false,
  ],
  'google_calendar.create_event': [
    { summary: 'Lunch', start: START, end: END },
    rawEvent,
    false,
  ],
  'google_calendar.update_event': [
    { event_id: 'ev1', summary: 'Brunch' },
    rawEvent,
    true,
  ],
  'google_calendar.delete_event': [{ event_id: 'ev1' }, {}, true],
};

test('every tool succeeds and its result matches the output schema', async () => {
  for (const [id, [input, reply]] of Object.entries(CASES)) {
    const { result } = await run(id, input, () =>
      id.endsWith('delete_event')
        ? new Response(null, { status: 204 })
        : jsonResponse(reply),
    );
    assert.equal(result.status, 200, id);
    assertMatchesSchema(schemaOf(id), result.data);
  }
});

test('every tool maps expiry, quota, not found and provider failure without leaking the provider body', async () => {
  const quota = (reason) =>
    jsonResponse({ error: { message: secret, errors: [{ reason }] } }, 403);
  const failures = [
    [() => jsonResponse({ error: secret }, 401), 409, 'connection_expired'],
    [() => quota('quotaExceeded'), 429, 'provider_rate_limited'],
    [() => quota('rateLimitExceeded'), 429, 'provider_rate_limited'],
    [() => jsonResponse({ error: secret }, 429), 429, 'provider_rate_limited'],
    [() => quota('forbidden'), 502, 'provider_error'],
    [() => new Error(secret), 502, 'provider_unavailable'],
    [() => jsonResponse({ error: secret }, 500), 502, 'provider_error'],
  ];
  for (const [id, [input, , hasNotFound]] of Object.entries(CASES)) {
    for (const [answer, status, error] of failures) {
      const { result } = await run(id, input, answer);
      assert.deepEqual([result.status, result.error], [status, error], id);
      assert.ok(!JSON.stringify(result).includes(secret));
    }
    const { result } = await run(id, input, () => jsonResponse({}, 404));
    assert.deepEqual(
      [result.status, result.error],
      hasNotFound ? [404, 'no_data'] : [502, 'provider_error'],
      id,
    );
  }
});

test('invalid input is rejected for every tool', () => {
  const bad = {
    'google_calendar.list_calendars': [{ max_results: 0 }, { x: 1 }],
    'google_calendar.list_events': [
      { calendar_id: 'a b' },
      { time_min: 'yesterday' },
      { time_min: END, time_max: START },
      { query: ' ' },
      { max_results: 251 },
    ],
    'google_calendar.get_event': [{}, { event_id: 'a/b' }],
    'google_calendar.free_busy': [
      { time_min: START },
      { time_min: START, time_max: END, calendar_ids: [] },
    ],
    'google_calendar.create_event': [
      { summary: 'x', start: START },
      { summary: 'x', start: '2026-05-01', end: END },
      { summary: 'x', start: END, end: START },
      { summary: 'x', start: START, end: END, attendees: ['nope'] },
      { summary: 'x', start: START, end: END, send_updates: 'yes' },
    ],
    'google_calendar.update_event': [
      { event_id: 'ev1' },
      { event_id: 'ev1', time_zone: 'Asia/Seoul' },
      { summary: 'x' },
    ],
    'google_calendar.delete_event': [{}, { event_id: 'ev1', extra: 1 }],
  };
  assert.deepEqual(Object.keys(bad).sort(), Object.keys(CASES).sort());
  for (const [id, inputs] of Object.entries(bad))
    for (const input of inputs)
      assert.equal(
        parseCalendarInput(id, input),
        null,
        `${id} ${JSON.stringify(input)}`,
      );
  assert.equal(parseCalendarInput('google_calendar.get_event', null), null);
});

test('list_events sends the range and query, and writes email no guests unless asked', async () => {
  const list = await run(
    'google_calendar.list_events',
    { time_min: START, time_max: END, query: 'lunch', max_results: 5 },
    () => jsonResponse({ items: [rawEvent], nextPageToken: 'n' }),
  );
  const sent = new URL(list.fetcher.calls[0].url);
  assert.equal(sent.pathname, '/calendar/v3/calendars/primary/events');
  assert.equal(sent.searchParams.get('q'), 'lunch');
  assert.equal(sent.searchParams.get('timeMin'), START);
  assert.equal(sent.searchParams.get('singleEvents'), 'true');
  assert.equal(list.result.data.next_page_token, 'n');
  assert.equal(list.result.data.events[0].attendees[0].email, 'a@example.com');

  const body = { summary: 'Lunch', start: START, end: END };
  for (const [extra, expected] of [
    [{}, 'none'],
    [{ send_updates: false }, 'none'],
    [{ send_updates: true }, 'all'],
  ]) {
    for (const [id, input, method] of [
      ['google_calendar.create_event', body, 'POST'],
      [
        'google_calendar.update_event',
        { event_id: 'ev1', summary: 'x' },
        'PATCH',
      ],
      ['google_calendar.delete_event', { event_id: 'ev1' }, 'DELETE'],
    ]) {
      const { fetcher } = await run(id, { ...input, ...extra }, () =>
        method === 'DELETE'
          ? new Response(null, { status: 204 })
          : jsonResponse(rawEvent),
      );
      assert.equal(fetcher.calls[0].init.method, method);
      assert.equal(
        new URL(fetcher.calls[0].url).searchParams.get('sendUpdates'),
        expected,
      );
    }
  }
  const { fetcher } = await run(
    'google_calendar.create_event',
    {
      ...body,
      start: '2026-05-01',
      end: '2026-05-02',
      attendees: ['a@example.com'],
    },
    () => jsonResponse(rawEvent),
  );
  assert.deepEqual(JSON.parse(fetcher.calls[0].init.body), {
    summary: 'Lunch',
    start: { date: '2026-05-01' },
    end: { date: '2026-05-02' },
    attendees: [{ email: 'a@example.com' }],
  });
});

test('free_busy reports a calendar Google could not read instead of failing', async () => {
  const { result } = await run(
    'google_calendar.free_busy',
    { time_min: START, time_max: END, calendar_ids: ['primary', 'x@y.com'] },
    () =>
      jsonResponse({
        calendars: {
          primary: { busy: [] },
          'x@y.com': { errors: [{ reason: 'notFound' }] },
        },
      }),
  );
  assert.deepEqual(
    result.data.calendars.map((c) => [c.id, c.error]),
    [
      ['primary', null],
      ['x@y.com', 'notFound'],
    ],
  );
});

test('each tool asks for its own scope, and writes need approval', () => {
  const calendar = tools.filter((tool) => tool.provider === 'google_calendar');
  assert.deepEqual(
    calendar.map((tool) => tool.id).sort(),
    Object.keys(CASES).sort(),
  );
  for (const tool of calendar) {
    const write = tool.access === 'write';
    assert.deepEqual(tool.connection, {
      provider: 'google',
      scope: write ? WRITE : READ,
    });
    assert.equal(tool.approval, write ? 'required' : undefined);
    // A write is destructive unless it says `destructive: false`.
    if (write)
      assert.equal(
        tool.destructive === false,
        tool.id !== 'google_calendar.delete_event',
      );
    assert.match(tool.description, /캘린더/);
  }
});

test('update_event nulls the other form so an event can switch between timed and all-day', async () => {
  const patch = async (input) =>
    JSON.parse(
      (
        await run(
          'google_calendar.update_event',
          { event_id: 'ev1', ...input },
          () => jsonResponse(rawEvent),
        )
      ).fetcher.calls[0].init.body,
    );
  assert.deepEqual(await patch({ start: '2026-05-01', end: '2026-05-02' }), {
    start: { date: '2026-05-01', dateTime: null, timeZone: null },
    end: { date: '2026-05-02', dateTime: null, timeZone: null },
  });
  assert.deepEqual(
    await patch({ start: START, end: END, time_zone: 'Asia/Seoul' }),
    {
      start: { dateTime: START, timeZone: 'Asia/Seoul', date: null },
      end: { dateTime: END, timeZone: 'Asia/Seoul', date: null },
    },
  );
});

test('a 400 on a write is invalid_input, and an already-deleted event (410) is no_data', async () => {
  for (const id of [
    'google_calendar.create_event',
    'google_calendar.update_event',
  ]) {
    const { result } = await run(id, CASES[id][0], () =>
      jsonResponse({ error: secret }, 400),
    );
    assert.deepEqual([result.status, result.error], [400, 'invalid_input'], id);
    assert.ok(!JSON.stringify(result).includes(secret));
  }
  const { result } = await run(
    'google_calendar.delete_event',
    { event_id: 'ev1' },
    () => jsonResponse({}, 410),
  );
  assert.deepEqual([result.status, result.error], [404, 'no_data']);
});

test('an all-day event ends after its start day; a timed one may end at its start', () => {
  const day = { summary: 'x', start: '2026-05-01' };
  assert.equal(
    parseCalendarInput('google_calendar.create_event', {
      ...day,
      end: '2026-05-01',
    }),
    null,
  );
  assert.ok(
    parseCalendarInput('google_calendar.create_event', {
      ...day,
      end: '2026-05-02',
    }),
  );
  assert.ok(
    parseCalendarInput('google_calendar.create_event', {
      summary: 'x',
      start: START,
      end: START,
    }),
  );
});

test('impossible dates and hour 24 are refused before any request', () => {
  for (const time_min of [
    '2026-02-30T10:00:00Z',
    '2026-05-01T24:00:00Z',
    '2026-05-01T24:00+09:00',
  ])
    assert.equal(
      parseCalendarInput('google_calendar.list_events', { time_min }),
      null,
    );
  assert.equal(
    parseCalendarInput('google_calendar.create_event', {
      summary: 'x',
      start: '2026-02-30',
      end: '2026-03-01',
    }),
    null,
  );
});

test('list_events and free_busy map a Google 400 to invalid_input', async () => {
  for (const [id, input] of [
    ['google_calendar.list_events', {}],
    [
      'google_calendar.free_busy',
      { time_min: START, time_max: END, calendar_ids: ['primary'] },
    ],
  ]) {
    const { result } = await run(id, input, () =>
      jsonResponse({ error: secret }, 400),
    );
    assert.equal(result.error, 'invalid_input');
  }
});

test('calendar ids . and .. are refused for reads and deletes', () => {
  for (const id of ['get_event', 'delete_event'])
    for (const calendar_id of ['.', '..'])
      assert.equal(
        parseCalendarInput(`google_calendar.${id}`, {
          calendar_id,
          event_id: 'x',
        }),
        null,
      );
});
