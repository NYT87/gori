import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const missing = { status: 503, error: 'provider_not_configured' };
const withKey = (apiKey = 'ABCDEF0123456789') => ({
  get: async () => ({ secrets: { apiKey } }),
  missing,
});
const noKey = { get: async () => null, missing };
const SERIES = {
  StatisticSearch: {
    list_total_count: 6,
    row: [
      {
        STAT_CODE: '722Y001',
        ITEM_CODE1: '0101000',
        UNIT_NAME: '연%',
        TIME: '202301',
        DATA_VALUE: '3.5',
      },
    ],
  },
};
const TABLES = {
  StatisticTableList: {
    list_total_count: 3,
    row: [
      { STAT_CODE: '0000000048', STAT_NAME: '1.3. 금리', SRCH_YN: 'N' },
      {
        STAT_CODE: '722Y001',
        STAT_NAME: '1.3.1. 한국은행 기준금리',
        SRCH_YN: 'Y',
      },
      { STAT_CODE: '121Y006', STAT_NAME: '예금은행 대출금리', SRCH_YN: 'Y' },
    ],
  },
};
const call = (id, input, fetcher, store = withKey()) =>
  executeTool(id, input, store, fetcher);
const failed = (status, error) => ({ status, error, providerAttempts: 1 });
const RESULT = (CODE) => ({ RESULT: { CODE, MESSAGE: 'secret detail' } });

test('get_series puts the key and parameters in the URL path', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(SERIES));
  const result = await call(
    'ecos.get_series',
    {
      table: '722Y001',
      frequency: 'M',
      start: '202301',
      end: '202306',
      items: ['0101000', '*AA'],
      page_size: 10,
    },
    fetcher,
  );
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items, SERIES.StatisticSearch.row);
  assert.equal(result.data.total_count, 6);
  assertMatchesSchema(
    tools.find((tool) => tool.id === 'ecos.get_series').outputSchema,
    result.data,
  );
  assert.equal(
    fetcher.calls[0].url,
    'https://ecos.bok.or.kr/api/StatisticSearch/ABCDEF0123456789/json/kr/1/10/722Y001/M/202301/202306/0101000/*AA',
  );
});

test('the other tools build their paths and page by row range', async () => {
  const fetcher = scriptedFetcher(
    () =>
      jsonResponse({ KeyStatisticList: { list_total_count: 101, row: [] } }),
    () =>
      jsonResponse({ StatisticItemList: { list_total_count: 1, row: [{}] } }),
  );
  await call('ecos.list_key_statistics', { page: 2, page_size: 50 }, fetcher);
  await call('ecos.list_items', { table: '722Y001' }, fetcher);
  assert.deepEqual(
    fetcher.calls.map((c) => c.url.slice('https://ecos.bok.or.kr/api/'.length)),
    [
      'KeyStatisticList/ABCDEF0123456789/json/kr/51/100',
      'StatisticItemList/ABCDEF0123456789/json/kr/1/100/722Y001',
    ],
  );
});

test('search_tables filters the table list by name and pages it', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(TABLES));
  const result = await call('ecos.search_tables', { query: '금리' }, fetcher);
  assert.equal(result.data.total_count, 2);
  assert.deepEqual(
    result.data.items.map((row) => row.STAT_CODE),
    ['722Y001', '121Y006'],
  );
  const paged = await call(
    'ecos.search_tables',
    { query: '금리', page: 2, page_size: 1 },
    fetcher,
  );
  assert.deepEqual(
    paged.data.items.map((row) => row.STAT_CODE),
    ['121Y006'],
  );
});

test('invalid input is rejected before calling ECOS', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(SERIES));
  const base = {
    table: '722Y001',
    frequency: 'M',
    start: '202301',
    end: '202306',
  };
  for (const [id, bad] of [
    ['ecos.get_series', {}],
    ['ecos.get_series', { ...base, frequency: 'X' }],
    ['ecos.get_series', { ...base, start: '2023' }],
    ['ecos.get_series', { ...base, start: '202313' }],
    ['ecos.get_series', { ...base, start: '202307' }],
    [
      'ecos.get_series',
      { ...base, frequency: 'Q', start: '2023Q5', end: '2023Q6' },
    ],
    ['ecos.get_series', { ...base, table: '../x' }],
    ['ecos.get_series', { ...base, items: ['a/b'] }],
    ['ecos.get_series', { ...base, items: Array(5).fill('0101000') }],
    ['ecos.get_series', { ...base, frequency: ['M'] }],
    ['ecos.get_series', { ...base, frequency: { toString: null } }],
    [
      'ecos.get_series',
      { ...base, frequency: 'D', start: '20230229', end: '20230301' },
    ],
    [
      'ecos.get_series',
      { ...base, frequency: 'D', start: '20230301', end: '20230231' },
    ],
    [
      'ecos.get_series',
      { ...base, frequency: 'D', start: '20230100', end: '20230131' },
    ],
    ['ecos.get_series', { ...base, page: 101, page_size: 1000 }],
    ['ecos.get_series', { ...base, extra: 1 }],
    ['ecos.get_series', { ...base, page: 0 }],
    ['ecos.get_series', { ...base, page_size: 1001 }],
    ['ecos.list_items', {}],
    ['ecos.list_items', { table: 'a b' }],
    ['ecos.search_tables', { query: '  ' }],
    ['ecos.search_tables', {}],
    ['ecos.list_key_statistics', { table: '722Y001' }],
  ]) {
    const result = await call(id, bad, fetcher);
    assert.equal(result.status, 400, `${id} ${JSON.stringify(bad)}`);
    assert.equal(result.error, 'invalid_input');
  }
  assert.equal(fetcher.calls.length, 0);
});

test('a missing key answers the missing response', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(SERIES));
  assert.deepEqual(await call('ecos.list_key_statistics', {}, fetcher, noKey), {
    ...missing,
    providerAttempts: 0,
  });
  assert.equal(fetcher.calls.length, 0);
});

test('a key that could change the path is never sent', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(SERIES));
  for (const key of ['..', '.', 'a/../b', 'a?b', '']) {
    const result = await call(
      'ecos.list_key_statistics',
      {},
      fetcher,
      withKey(key),
    );
    assert.deepEqual(
      result,
      { status: 403, error: 'provider_key_invalid', providerAttempts: 0 },
      key,
    );
  }
  assert.equal(fetcher.calls.length, 0);
});

test('INFO-200 is an empty result', async () => {
  const result = await call(
    'ecos.get_series',
    { table: '722Y001', frequency: 'A', start: '2015', end: '2021' },
    scriptedFetcher(() => jsonResponse(RESULT('INFO-200'))),
  );
  assert.deepEqual(result, {
    status: 200,
    data: {
      total_count: 0,
      page: 1,
      page_size: 100,
      items: [],
      source: '한국은행 경제통계시스템 (ECOS)',
    },
    providerAttempts: 1,
  });
});

test('errors, also with HTTP 200, become stable codes without the provider text', async () => {
  const run = (handler) =>
    call('ecos.list_key_statistics', {}, scriptedFetcher(handler));
  // The invalid key code, even on HTTP 200, is its own error.
  assert.deepEqual(
    await run(() => jsonResponse(RESULT('INFO-100'))),
    failed(403, 'provider_key_invalid'),
  );
  // Any other result code is a provider error.
  for (const code of ['INFO-300', 'ERROR-101', 'ERROR-500'])
    assert.deepEqual(
      await run(() => jsonResponse(RESULT(code))),
      failed(502, 'provider_error'),
      code,
    );
  // The limit code and HTTP 429.
  const limited = failed(429, 'provider_rate_limited');
  assert.deepEqual(await run(() => jsonResponse(RESULT('ERROR-602'))), limited);
  assert.deepEqual(await run(() => new Response('', { status: 429 })), limited);
  for (const body of [
    '<html>x</html>',
    '[]',
    'null',
    '{}',
    '{"KeyStatisticList":{}}',
  ])
    assert.deepEqual(
      await run(() => new Response(body, { status: 200 })),
      failed(502, 'provider_error'),
      body,
    );
  assert.deepEqual(
    await run(() => new Response('x', { status: 500 })),
    failed(502, 'provider_error'),
  );
  assert.deepEqual(
    await run(() => new Error('down')),
    failed(502, 'provider_unavailable'),
  );
  const result = await run(() => jsonResponse(RESULT('INFO-100')));
  assert.equal(result.error, 'provider_key_invalid');
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.ok(!JSON.stringify(result).includes('ABCDEF'));
});

test('daily dates accept real days, leap days included, and the last row stays bounded', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(SERIES));
  const result = await call(
    'ecos.get_series',
    {
      table: '722Y001',
      frequency: 'D',
      start: '20240229',
      end: '20240301',
      page: 100,
      page_size: 1000,
    },
    fetcher,
  );
  assert.equal(result.status, 200);
  assert.match(
    fetcher.calls[0].url,
    /\/json\/kr\/99001\/100000\/722Y001\/D\/20240229\/20240301$/,
  );
});

test('a reply over the size cap is a provider_error and the read stops', async () => {
  let pulls = 0;
  const chunk = new Uint8Array(1_000_000).fill(32);
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });
  const fetcher = scriptedFetcher(() => new Response(body, { status: 200 }));
  const result = await call('ecos.search_tables', { query: '금리' }, fetcher);
  assert.deepEqual(result, failed(502, 'provider_error'));
  assert.ok(pulls < 20, `read ${pulls} chunks`);
});
