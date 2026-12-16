import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import { parseKrxInput } from '../src/krx/api.js';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const STOCK = 'krx.get_stock_prices';
const withKey = {
  get: async () => ({ secrets: { serviceKey: 'a+b/c==' } }),
  missing: { status: 403, error: 'provider_not_connected' },
};
const noKey = { ...withKey, get: async () => null };
const ok = (items, totalCount = 1) =>
  jsonResponse({
    response: {
      header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' },
      body: { numOfRows: 20, pageNo: 1, totalCount, items },
    },
  });
const resultCode = (code) =>
  jsonResponse({ response: { header: { resultCode: code, resultMsg: 'X' } } });

test('get_stock_prices calls the stock price operation with the key and a date range', async () => {
  const item = { basDt: '20261210', srtnCd: '005930', clpr: '71000' };
  const fetcher = scriptedFetcher(() => ok({ item: [item] }));
  const result = await executeTool(
    STOCK,
    { ticker: '005930', start_date: '2026-12-01', end_date: '2026-12-10' },
    withKey,
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2',
  );
  assert.equal(url.searchParams.get('serviceKey'), 'a+b/c==');
  assert.equal(url.searchParams.get('resultType'), 'json');
  assert.equal(url.searchParams.get('likeSrtnCd'), '005930');
  assert.equal(url.searchParams.get('beginBasDt'), '20261201');
  // endBasDt is exclusive, so the last day is sent as the day after.
  assert.equal(url.searchParams.get('endBasDt'), '20261211');
  assert.equal(fetcher.calls[0].init.redirect, 'error');
  assert.deepEqual(result, {
    status: 200,
    data: {
      total_count: 1,
      page: 1,
      page_size: 20,
      items: [item],
      source: '금융위원회, 한국거래소 (data.go.kr)',
    },
    providerAttempts: 1,
  });
  assertMatchesSchema(
    tools.find((tool) => tool.id === STOCK).outputSchema,
    result.data,
  );
});

test('each tool calls its operation; one item or none still gives a list', async () => {
  for (const [id, input, path, param, items, expected] of [
    [
      'krx.list_tickers',
      { name: ' 삼성 ', date: '2026-12-10' },
      'GetKrxListedInfoService_V2/getItemInfo_V2',
      ['likeItmsNm', '삼성'],
      { item: { srtnCd: 'A005930' } },
      [{ srtnCd: 'A005930' }],
    ],
    [
      'krx.get_market_prices',
      { date: '2026-12-10', market: 'kosdaq' },
      'GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2',
      ['mrktCls', 'KOSDAQ'],
      '',
      [],
    ],
    [
      'krx.get_index_prices',
      { name: '코스피', date: '2026-12-10' },
      'GetMarketIndexInfoService_V2/getStockMarketIndex_V2',
      ['idxNm', '코스피'],
      { item: [] },
      [],
    ],
    [
      'krx.get_etf_prices',
      { ticker: '069500' },
      'GetSecuritiesProductInfoService_V2/getETFPriceInfo_V2',
      ['likeSrtnCd', '069500'],
      { item: [{ srtnCd: '069500' }] },
      [{ srtnCd: '069500' }],
    ],
  ]) {
    const fetcher = scriptedFetcher(() => ok(items));
    const result = await executeTool(id, input, withKey, fetcher);
    const url = new URL(fetcher.calls[0].url);
    assert.equal(url.pathname, `/1160100/${path}`, id);
    assert.equal(url.searchParams.get(param[0]), param[1], id);
    assert.deepEqual(result.data.items, expected, id);
  }
});

test('parses input: one date or a range, defaults for paging', () => {
  assert.deepEqual(
    parseKrxInput('krx.get_market_prices', { date: '2026-02-28' }),
    { basDt: '20260228', pageNo: 1, numOfRows: 20 },
  );
  assert.deepEqual(
    parseKrxInput(STOCK, {
      ticker: '0004V0',
      end_date: '2026-12-31',
      page: 2,
      page_size: 100,
    }),
    { likeSrtnCd: '0004V0', endBasDt: '20270101', pageNo: 2, numOfRows: 100 },
  );
  // A code as list_tickers returns it works for a price lookup.
  assert.equal(
    parseKrxInput(STOCK, { ticker: 'A005930' }).likeSrtnCd,
    '005930',
  );
});

test('rejects invalid tickers, dates and inputs before calling data.go.kr', async () => {
  const fetcher = scriptedFetcher(() => ok({ item: [] }));
  for (const [id, bad] of [
    [STOCK, {}],
    [STOCK, { ticker: '5930' }],
    [STOCK, { ticker: '005930 ' }],
    [STOCK, { ticker: 'B005930' }],
    [STOCK, { ticker: 5930 }],
    [STOCK, { ticker: '005930', date: '2026-02-30' }],
    [STOCK, { ticker: '005930', start_date: '20260101' }],
    [
      STOCK,
      { ticker: '005930', start_date: '2026-03-02', end_date: '2026-03-01' },
    ],
    [STOCK, { ticker: '005930', date: '2026-03-02', start_date: '2026-03-01' }],
    [STOCK, { ticker: '005930', page_size: 101 }],
    [STOCK, { ticker: '005930', market: 'kospi' }],
    ['krx.get_market_prices', {}],
    ['krx.get_market_prices', { date: '2026-12-10', market: 'KOSPI' }],
    ['krx.list_tickers', { name: '  ' }],
    ['krx.get_index_prices', { name: 'x'.repeat(101) }],
  ]) {
    assert.equal(
      (await executeTool(id, bad, withKey, fetcher)).status,
      400,
      JSON.stringify(bad),
    );
  }
  assert.equal(fetcher.calls.length, 0);
});

test('without a saved key the call is refused before data.go.kr', async () => {
  const fetcher = scriptedFetcher(() => ok({ item: [] }));
  assert.deepEqual(
    await executeTool(STOCK, { ticker: '005930' }, noKey, fetcher),
    { status: 403, error: 'provider_not_connected', providerAttempts: 0 },
  );
  assert.equal(fetcher.calls.length, 0);
});

test('call limits are provider_rate_limited; other failures never forward the body', async () => {
  const run = async (response) =>
    executeTool(
      STOCK,
      { ticker: '005930' },
      withKey,
      scriptedFetcher(() => response),
    );
  const xml = (code) =>
    new Response(
      `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SECRET-BODY</errMsg><returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`,
    );
  const gwJson = (code, status) =>
    new Response(
      JSON.stringify({
        OpenAPI_ServiceResponse: {
          cmmMsgHeader: { errMsg: 'SECRET-BODY', returnReasonCode: `${code}` },
        },
      }),
      { status },
    );
  for (const [response, status, error] of [
    [xml(22), 429, 'provider_rate_limited'],
    [xml(23), 429, 'provider_rate_limited'],
    [resultCode('22'), 429, 'provider_rate_limited'],
    [
      new Response('SECRET-BODY', { status: 429 }),
      429,
      'provider_rate_limited',
    ],
    // A key without approval for this API gets the same code as on the data.go.kr tools.
    [xml(30), 403, 'provider_key_not_approved'],
    [xml(29), 403, 'provider_ip_blocked'],
    [xml(32), 403, 'provider_ip_blocked'],
    [gwJson(29, 403), 403, 'provider_ip_blocked'],
    [gwJson(32, 401), 403, 'provider_ip_blocked'],
    [gwJson(20, 401), 403, 'provider_key_not_approved'],
    [gwJson(22, 400), 429, 'provider_rate_limited'],
    [gwJson(0, 401), 403, 'provider_key_not_approved'],
    [new Response('', { status: 401 }), 403, 'provider_key_not_approved'],
    [resultCode('10'), 502, 'provider_error'],
    [new Response('SECRET-BODY', { status: 500 }), 502, 'provider_error'],
    [new Response('SECRET-BODY'), 502, 'provider_error'],
    [new Error('SECRET-BODY'), 502, 'provider_unavailable'],
  ]) {
    const result = await run(response);
    assert.deepEqual(result, { status, error, providerAttempts: 1 });
    assert.ok(!JSON.stringify(result).includes('SECRET'));
  }
  // 03 is data.go.kr's "no data": an empty page, not an error.
  const empty = await run(resultCode('03'));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.data.items, []);
});

test('every krx tool states how fresh its data is', () => {
  const krx = tools.filter((tool) => tool.provider === 'krx');
  assert.equal(krx.length, 5);
  for (const tool of krx) assert.match(tool.summary, /next business day/);
});
