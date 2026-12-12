import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const TRACK = 'delivery_tracker.track';
const CARRIERS = 'delivery_tracker.list_carriers';
const withKey = {
  get: async () => ({ secrets: { clientId: 'cid', clientSecret: 'csec' } }),
  missing: { status: 503, error: 'provider_not_configured' },
};
const noKey = {
  get: async () => null,
  missing: { status: 503, error: 'provider_not_configured' },
};
const input = { carrier: 'kr.cjlogistics', tracking_number: '9876543210' };
const node = (code, name, description = null) => ({
  time: '2026-12-10T09:00:00+09:00',
  status: { code, name },
  description,
  location: { name: '서울 강남 터미널' },
});
// Delivery Tracker lists events oldest first.
const tracked = (events, last = events.at(-1)) => ({
  data: {
    track: {
      trackingNumber: '9876543210',
      lastEvent: last,
      events: { edges: events.map((n) => ({ node: n })) },
    },
  },
});
const failure = (status, error) => ({ status, error, providerAttempts: 1 });

test('track returns status, delivered flag and events', async () => {
  const events = [
    node('OUT_FOR_DELIVERY', '배송출발'),
    node('DELIVERED', '배송완료', '문 앞에 두었습니다'),
  ];
  const fetcher = scriptedFetcher(() => jsonResponse(tracked(events)));
  const result = await executeTool(TRACK, input, withKey, fetcher);
  const call = fetcher.calls[0];
  assert.equal(call.url, 'https://apis.tracker.delivery/graphql');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.Authorization, 'TRACKQL-API-KEY cid:csec');
  assert.equal(call.init.redirect, 'error');
  // Events come oldest first, so the newest 20 are the last 20.
  assert.match(JSON.parse(call.init.body).query, /events\(last: 20\)/);
  assert.deepEqual(JSON.parse(call.init.body).variables, {
    carrierId: 'kr.cjlogistics',
    trackingNumber: '9876543210',
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.delivered, true);
  assert.deepEqual(result.data.status, { code: 'DELIVERED', name: '배송완료' });
  assert.equal(result.data.events.length, 2);
  assert.equal(result.data.events[0].location, '서울 강남 터미널');
  assert.equal(result.data.last_event.description, '문 앞에 두었습니다');
  assertMatchesSchema(
    tools.find((tool) => tool.id === TRACK).outputSchema,
    result.data,
  );
});

test('track is not delivered while in transit and handles no events', async () => {
  const transit = await executeTool(
    TRACK,
    input,
    withKey,
    scriptedFetcher(() =>
      jsonResponse(tracked([node('IN_TRANSIT', '이동중')])),
    ),
  );
  assert.equal(transit.data.delivered, false);
  const empty = await executeTool(
    TRACK,
    input,
    withKey,
    scriptedFetcher(() => jsonResponse(tracked([], null))),
  );
  assert.deepEqual(
    { ...empty.data, carrier: 0, tracking_number: 0 },
    {
      carrier: 0,
      tracking_number: 0,
      status: null,
      delivered: false,
      last_event: null,
      events: [],
    },
  );
});

test('the query never asks for sender, recipient or contact data', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(tracked([])));
  await executeTool(TRACK, input, withKey, fetcher);
  await executeTool(CARRIERS, {}, withKey, fetcher);
  for (const call of fetcher.calls) {
    const { query } = JSON.parse(call.init.body);
    for (const word of [
      'sender',
      'recipient',
      'contact',
      'carrierSpecificData',
    ])
      assert.ok(!query.includes(word), `${word} in ${query}`);
  }
});

test('a description holding a phone number is dropped', async () => {
  for (const text of [
    '홍길동 010-1234-5678',
    '배달기사 01012345678',
    '연락처 +82 10-1234-5678',
    '02-123-4567 문의',
    '기사 010 (1234) 5678',
    '기사 010 - 1234 - 5678',
    '기사 +1 415-555-2671',
    '기사 010/1234/5678',
    '기사 010·1234·5678',
  ]) {
    const result = await executeTool(
      TRACK,
      input,
      withKey,
      scriptedFetcher(() =>
        jsonResponse(tracked([node('IN_TRANSIT', '이동중', text)])),
      ),
    );
    assert.equal(result.data.events[0].description, null, text);
    assert.equal(result.data.last_event.description, null, text);
    assert.ok(!JSON.stringify(result).includes('5678'), text);
  }
});

test('track rejects invalid input before calling the provider', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse({}));
  for (const bad of [
    {},
    { carrier: 'kr.cjlogistics' },
    { tracking_number: '1' },
    { carrier: '', tracking_number: '1' },
    { carrier: 'Bad Carrier!', tracking_number: '1' },
    { carrier: 'kr.cjlogistics', tracking_number: '12 34' },
    { carrier: 'kr.cjlogistics', tracking_number: 'x'.repeat(41) },
    { carrier: 1, tracking_number: '1' },
    { ...input, extra: true },
  ])
    assert.equal(
      (await executeTool(TRACK, bad, withKey, fetcher)).status,
      400,
      JSON.stringify(bad),
    );
  for (const bad of [{ search: '' }, { search: 1 }, { other: 'x' }])
    assert.equal(
      (await executeTool(CARRIERS, bad, withKey, fetcher)).status,
      400,
      JSON.stringify(bad),
    );
  assert.equal(fetcher.calls.length, 0);
});

test('without credentials nothing is sent', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse({}));
  assert.deepEqual(await executeTool(TRACK, input, noKey, fetcher), {
    status: 503,
    error: 'provider_not_configured',
    providerAttempts: 0,
  });
  assert.equal(fetcher.calls.length, 0);
});

test('GraphQL error codes map to stable codes, even inside HTTP 200', async () => {
  const cases = [
    ['UNAUTHENTICATED', 403, 'provider_key_invalid'],
    ['FORBIDDEN', 403, 'provider_key_invalid'],
    ['NOT_FOUND', 404, 'no_data'],
    ['BAD_REQUEST', 400, 'invalid_input'],
    ['INTERNAL', 502, 'provider_unavailable'],
    ['SOMETHING_ELSE', 502, 'provider_error'],
  ];
  for (const [code, status, error] of cases)
    for (const httpStatus of [200, 400])
      assert.deepEqual(
        await executeTool(
          TRACK,
          input,
          withKey,
          scriptedFetcher(() =>
            jsonResponse(
              {
                data: null,
                errors: [{ message: 'secret detail', extensions: { code } }],
              },
              httpStatus,
            ),
          ),
        ),
        failure(status, error),
        `${code} ${httpStatus}`,
      );
});

test('HTTP failures, bad bodies, timeouts and network errors hide the body', async () => {
  const run = (handler) =>
    executeTool(TRACK, input, withKey, scriptedFetcher(handler));
  assert.deepEqual(
    await run(() => new Response('secret', { status: 429 })),
    failure(429, 'provider_rate_limited'),
  );
  assert.deepEqual(
    await run(() => new Response('secret', { status: 401 })),
    failure(403, 'provider_key_invalid'),
  );
  for (const response of [
    () => new Response('secret', { status: 500 }),
    () => new Response('<html>', { status: 200 }),
    () => jsonResponse({ data: {} }),
    () => jsonResponse({ data: { track: null } }),
  ])
    assert.deepEqual(await run(response), failure(502, 'provider_error'));
  const timeout = new DOMException('timed out', 'TimeoutError');
  for (const error of [timeout, new Error('down')])
    assert.deepEqual(
      await run(() => error),
      failure(502, 'provider_unavailable'),
    );
  // Headers arrived, then the body timed out.
  const slowBody = new Response('{}');
  slowBody.json = () => Promise.reject(timeout);
  assert.deepEqual(
    await run(() => slowBody),
    failure(502, 'provider_unavailable'),
  );
});

test('list_carriers returns ids and names and passes the search text', async () => {
  const fetcher = scriptedFetcher(() =>
    jsonResponse({
      data: {
        carriers: {
          edges: [
            { node: { id: 'kr.hanjin', name: '한진택배' } },
            { node: { id: 'kr.lotte', name: '롯데택배' } },
          ],
          pageInfo: { hasNextPage: true },
        },
      },
    }),
  );
  const result = await executeTool(
    CARRIERS,
    { search: ' 택배 ' },
    withKey,
    fetcher,
  );
  assert.deepEqual(JSON.parse(fetcher.calls[0].init.body).variables, {
    searchText: '택배',
    first: 100,
  });
  assert.deepEqual(result.data, {
    carriers: [
      { id: 'kr.hanjin', name: '한진택배' },
      { id: 'kr.lotte', name: '롯데택배' },
    ],
    has_more: true,
  });
  assertMatchesSchema(
    tools.find((tool) => tool.id === CARRIERS).outputSchema,
    result.data,
  );
});
