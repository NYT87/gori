import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNaverWorksInput, runNaverWorks } from '../src/naverworks/api.js';
import { tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const FROM = '2026-05-01T00:00:00+09:00';
const UNTIL = '2026-05-08T00:00:00+09:00';
const secret = 'SECRET-PROVIDER-BODY';
const run = async (toolId, input, ...handlers) => {
  const fetcher = scriptedFetcher(...handlers);
  const parsed = parseNaverWorksInput(toolId, input);
  assert.ok(parsed, `${toolId} input should be valid`);
  return {
    result: await runNaverWorks(toolId, parsed.input, 'tok', fetcher),
    fetcher,
  };
};
const schemaOf = (id) => tools.find((tool) => tool.id === id).outputSchema;
const EVENTS = {
  events: [
    {
      eventComponents: [
        {
          eventId: 'e1',
          summary: 'Lunch',
          start: { dateTime: '2026-05-01T12:00:00', timeZone: 'Asia/Seoul' },
          end: { dateTime: '2026-05-01T13:00:00', timeZone: 'Asia/Seoul' },
          organizer: { email: 'a@example.com', displayName: 'A' },
          recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TH', 7, 'EXDATE:20260507'],
          attendees: [{ email: 'b@example.com', partstat: 'ACCEPTED' }],
        },
        { eventId: 'e2', summary: 'Holiday', start: { date: '2026-05-05' } },
      ],
      organizerCalendarId: 'cal1',
    },
  ],
};
const TASKS = {
  tasks: [
    {
      taskId: 't1',
      title: 'Report',
      status: 'TODO',
      dueDate: null,
      assignees: [{ assigneeName: 'A', status: 'TODO' }],
    },
  ],
  responseMetaData: { nextCursor: 'c2' },
};
const CASES = {
  'naverworks.list_calendar_events': [{ from: FROM, until: UNTIL }, EVENTS],
  'naverworks.list_tasks': [{}, TASKS],
};

test('both tools succeed and match their output schemas', async () => {
  for (const [id, [input, reply]] of Object.entries(CASES)) {
    const { result } = await run(id, input, () => jsonResponse(reply));
    assert.equal(result.status, 200, id);
    assertMatchesSchema(schemaOf(id), result.data);
  }
});

test('events are flattened from their groups and the request is built from the input', async () => {
  const { result, fetcher } = await run(
    'naverworks.list_calendar_events',
    { from: FROM, until: UNTIL },
    () => jsonResponse(EVENTS),
  );
  assert.deepEqual(
    result.data.events.map((e) => [e.id, e.all_day, e.start]),
    [
      ['e1', false, '2026-05-01T12:00:00'],
      ['e2', true, '2026-05-05'],
    ],
  );
  const [call] = fetcher.calls;
  assert.equal(call.init.headers.Authorization, 'Bearer tok');
  assert.ok(
    call.url.startsWith(
      'https://www.worksapis.com/v1.0/users/me/calendar/events?',
    ),
  );
  assert.ok(
    call.url.includes('fromDateTime=2026-05-01T00%3A00%3A00%2B09%3A00'),
  );
  const named = await run(
    'naverworks.list_calendar_events',
    { calendar_id: 'cal@1', from: FROM, until: UNTIL },
    () => jsonResponse({}),
  );
  assert.ok(named.fetcher.calls[0].url.includes('/calendars/cal%401/events?'));
  assert.deepEqual(named.result.data.events, []);
});

test('an event carries its recurrence strings, and none when it has none', async () => {
  const { result } = await run(
    'naverworks.list_calendar_events',
    { from: FROM, until: UNTIL },
    () => jsonResponse(EVENTS),
  );
  assert.deepEqual(result.data.events[0].recurrence, [
    'RRULE:FREQ=WEEKLY;BYDAY=TH',
    'EXDATE:20260507',
  ]);
  assert.deepEqual(result.data.events[1].recurrence, []);
});

test('tasks carry their cursor and the query defaults', async () => {
  const { result, fetcher } = await run(
    'naverworks.list_tasks',
    { status: 'ALL', max_results: 10, cursor: 'c1' },
    () => jsonResponse(TASKS),
  );
  assert.equal(result.data.next_cursor, 'c2');
  assert.equal(result.data.tasks[0].due_date, null);
  const url = new URL(fetcher.calls[0].url);
  assert.equal(url.pathname, '/v1.0/users/me/tasks');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    categoryId: 'default',
    status: 'ALL',
    count: '10',
    cursor: 'c1',
  });
  const last = await run('naverworks.list_tasks', {}, () =>
    jsonResponse({ tasks: [], responseMetaData: { nextCursor: '' } }),
  );
  assert.equal(last.result.data.next_cursor, null);
});

test('provider failures map to stable codes without leaking the body', async () => {
  const failures = [
    [() => jsonResponse({ error: secret }, 401), 409, 'connection_expired'],
    [() => jsonResponse({ error: secret }, 404), 404, 'no_data'],
    [() => jsonResponse({ error: secret }, 400), 400, 'invalid_input'],
    [() => jsonResponse({ code: secret }, 429), 429, 'provider_rate_limited'],
    [() => jsonResponse({ error: secret }, 403), 502, 'provider_error'],
    [() => jsonResponse({ error: secret }, 500), 502, 'provider_error'],
    [() => jsonResponse(['not an object']), 502, 'provider_error'],
    [() => new Error(secret), 502, 'provider_unavailable'],
  ];
  for (const id of Object.keys(CASES))
    for (const [handler, status, error] of failures) {
      const { result } = await run(id, CASES[id][0], handler);
      assert.deepEqual([result.status, result.error], [status, error], id);
      assert.equal(result.providerAttempts, 1);
      assert.ok(!JSON.stringify(result).includes(secret));
    }
});

test('invalid input is refused before any call', () => {
  const bad = [
    ['naverworks.list_calendar_events', {}],
    ['naverworks.list_calendar_events', { from: FROM }],
    ['naverworks.list_calendar_events', { from: UNTIL, until: FROM }],
    [
      'naverworks.list_calendar_events',
      { from: FROM, until: '2026-07-01T00:00:00+09:00' },
    ],
    ['naverworks.list_calendar_events', { from: '2026-05-01', until: UNTIL }],
    [
      'naverworks.list_calendar_events',
      { from: '2026-05-01T00:00:00.5+09:00', until: UNTIL },
    ],
    // Impossible dates and out-of-range times that Date.parse would roll over into real ones.
    ...[
      '2026-02-30T00:00:00Z',
      '2026-02-29T00:00:00Z',
      '2026-13-01T00:00:00Z',
      '2026-00-10T00:00:00Z',
      '2026-04-31T00:00:00Z',
      '2026-05-00T00:00:00Z',
      '2026-05-01T24:00:00Z',
      '2026-05-01T00:60:00Z',
      '2026-05-01T00:00:60Z',
      '2026-05-01T00:00:00+24:00',
      '2026-05-01T00:00:00+09:60',
    ].flatMap((bad) => [
      ['naverworks.list_calendar_events', { from: bad, until: UNTIL }],
      ['naverworks.list_calendar_events', { from: FROM, until: bad }],
    ]),
    [
      'naverworks.list_calendar_events',
      { from: FROM, until: UNTIL, calendar_id: '../x' },
    ],
    ['naverworks.list_calendar_events', { from: FROM, until: UNTIL, x: 1 }],
    ['naverworks.list_tasks', { status: 'DONE' }],
    ['naverworks.list_tasks', { max_results: 101 }],
    ['naverworks.list_tasks', { max_results: 0 }],
    ['naverworks.list_tasks', { category_id: '' }],
    ['naverworks.list_tasks', { cursor: 'a b' }],
    ['naverworks.list_tasks', { x: 1 }],
    ['naverworks.list_tasks', null],
    ['naverworks.nope', {}],
  ];
  for (const [id, input] of bad)
    assert.equal(
      parseNaverWorksInput(id, input),
      null,
      `${id} ${JSON.stringify(input)}`,
    );
});

test('the tools need a connection holding their scope', () => {
  for (const [id, scope] of [
    ['naverworks.list_calendar_events', 'calendar.read'],
    ['naverworks.list_tasks', 'task.read'],
  ]) {
    const tool = tools.find((t) => t.id === id);
    assert.equal(tool.access, 'read');
    assert.equal(tool.connection.scope, scope);
  }
});

test('real dates and offset boundaries are accepted', () => {
  for (const [from, until] of [
    ['2028-02-29T00:00:00Z', '2028-03-05T00:00:00Z'],
    ['2026-05-01T23:59:59Z', '2026-05-03T00:00:00Z'],
    ['2026-05-01T00:00:00+23:59', '2026-05-03T00:00:00Z'],
    ['2026-05-01T00:00:00-23:59', '2026-05-03T00:00:00Z'],
  ])
    assert.ok(
      parseNaverWorksInput('naverworks.list_calendar_events', { from, until }),
      from,
    );
});

test('the calendar tool declares from and until as required', () => {
  const calendar = tools.find(
    (t) => t.id === 'naverworks.list_calendar_events',
  );
  assert.deepEqual(calendar.inputSchema.required, ['from', 'until']);
});

test('ids and cursors are URL-encoded in the path and the query', async () => {
  const { fetcher } = await run(
    'naverworks.list_tasks',
    { category_id: 'a@b', cursor: 'x+y/z=&q#' },
    () => jsonResponse({}),
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(url.searchParams.get('categoryId'), 'a@b');
  assert.equal(url.searchParams.get('cursor'), 'x+y/z=&q#');
  assert.ok(url.search.includes('cursor=x%2By%2Fz%3D%26q%23'));
});
