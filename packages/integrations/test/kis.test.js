import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  parseKisInput,
  runKis,
  threeMonthsAgoInKorea,
} from '../src/kis/api.js';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const REAL = 'https://openapi.koreainvestment.com:9443';
const PAPER = 'https://openapivts.koreainvestment.com:29443';
// A stand-in for core's token cache (one token, one issuer at a time), fresh for each test's key.
const memoryTokens = () => {
  let current = null;
  let pending = null;
  const handle = {
    get: async () => current?.token ?? null,
    drop: async (refused) => {
      if (current?.token === refused) current = null;
    },
    async issue(issue) {
      if (current && current.expires > Date.now()) return current.token;
      if (pending) {
        await pending.catch(() => {});
        return handle.issue(issue);
      }
      pending = issue();
      try {
        current = await pending;
        return current.token;
      } finally {
        pending = null;
      }
    },
  };
  return handle;
};
let n = 0;
const keyed = (mode = 'real') => {
  const tokens = memoryTokens();
  const secrets = {
    appKey: `PSkey${++n}`,
    appSecret: 'secret-value',
    accountNumber: '12345678',
    productCode: '01',
    mode,
  };
  return {
    secrets,
    store: {
      get: async () => ({ secrets, id: 'key-1' }),
      tokens: () => tokens,
      missing: { status: 503, error: 'provider_not_configured' },
    },
  };
};
const token = (value = 'tok-1', expires_in = 86400) =>
  jsonResponse({ access_token: value, token_type: 'Bearer', expires_in });
const ok = (body) => jsonResponse({ rt_cd: '0', msg_cd: 'MCA00000', ...body });
// Answers /oauth2/tokenP with a token and everything else with `api`.
const kis = (api, issued = () => token()) =>
  scriptedFetcher((url, init) =>
    url.includes('/oauth2/tokenP') ? issued(url, init) : api(url, init),
  );
const apiCalls = (fetcher) =>
  fetcher.calls.filter((call) => !call.url.includes('tokenP'));
const run = (id, input, store, fetcher) =>
  executeTool(id, input, store, fetcher);

test('the five tools are reads of a key-only integration', () => {
  const found = tools.filter((tool) => tool.provider === 'kis');
  assert.deepEqual(
    found.map((tool) => tool.id),
    [
      'kis.get_price',
      'kis.get_daily_prices',
      'kis.get_balance',
      'kis.get_buying_power',
      'kis.list_orders',
    ],
  );
  assert.ok(found.every((tool) => tool.access === 'read'));
});

test('get_price issues a token, then reads the quote with KIS headers', async () => {
  const { store, secrets } = keyed();
  const fetcher = kis(() => ok({ output: { stck_prpr: '70000' } }));
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 200,
    data: { price: { stck_prpr: '70000' } },
    providerAttempts: 2,
  });
  const [issue, read] = fetcher.calls;
  assert.equal(issue.url, `${REAL}/oauth2/tokenP`);
  assert.deepEqual(JSON.parse(issue.init.body), {
    grant_type: 'client_credentials',
    appkey: secrets.appKey,
    appsecret: 'secret-value',
  });
  const url = new URL(read.url);
  assert.equal(url.origin, REAL);
  assert.equal(
    url.pathname,
    '/uapi/domestic-stock/v1/quotations/inquire-price',
  );
  assert.equal(url.searchParams.get('FID_INPUT_ISCD'), '005930');
  assert.equal(read.init.headers.tr_id, 'FHKST01010100');
  assert.equal(read.init.headers.authorization, 'Bearer tok-1');
  assert.equal(read.init.headers.appkey, secrets.appKey);
  assert.equal(read.init.redirect, 'error');
  assertMatchesSchema(
    tools.find((tool) => tool.id === 'kis.get_price').outputSchema,
    result.data,
  );
});

test('parallel calls and later calls share one token', async () => {
  const { store } = keyed();
  const fetcher = kis(() => ok({ output: {} }));
  await Promise.all([
    run('kis.get_price', { ticker: '005930' }, store, fetcher),
    run('kis.get_price', { ticker: '000660' }, store, fetcher),
  ]);
  await run('kis.get_price', { ticker: '005930' }, store, fetcher);
  assert.equal(fetcher.calls.length - apiCalls(fetcher).length, 1);
  assert.equal(apiCalls(fetcher).length, 3);
});

test('an expired token is replaced', async () => {
  const { store } = keyed();
  let issued = 0;
  const fetcher = kis(
    () => ok({ output: {} }),
    () => token(`tok-${++issued}`, 30), // under the one-minute safety margin
  );
  await run('kis.get_price', { ticker: '005930' }, store, fetcher);
  await run('kis.get_price', { ticker: '005930' }, store, fetcher);
  assert.equal(issued, 2);
  assert.equal(apiCalls(fetcher)[1].init.headers.authorization, 'Bearer tok-2');
});

test('a token KIS refuses is renewed once and the call retried', async () => {
  const { store } = keyed();
  let issued = 0;
  let reads = 0;
  const fetcher = kis(
    () =>
      ++reads === 1
        ? jsonResponse({ rt_cd: '1', msg_cd: 'EGW00123', msg1: 'expired' }, 500)
        : ok({ output: { stck_prpr: '1' } }),
    () => token(`tok-${++issued}`),
  );
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.equal(result.status, 200);
  assert.equal(issued, 2);
  assert.equal(apiCalls(fetcher)[1].init.headers.authorization, 'Bearer tok-2');
});

test('a token KIS keeps refusing is a provider_error, not a loop', async () => {
  const { store } = keyed();
  const fetcher = kis(() => jsonResponse({ msg_cd: 'EGW00121' }, 401));
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 4,
  });
  assert.equal(apiCalls(fetcher).length, 2);
});

test('a refused key at the token endpoint is provider_error, body not forwarded', async () => {
  const { store } = keyed();
  const fetcher = kis(
    () => ok({}),
    () =>
      jsonResponse(
        { error_code: 'EGW00103', error_description: 'secret-detail' },
        403,
      ),
  );
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 1,
  });
  assert.ok(!JSON.stringify(result).includes('secret-detail'));
  assert.equal(apiCalls(fetcher).length, 0);
});

test('KIS refusing a second token within the minute is provider_rate_limited, and is retried later', async () => {
  const { store } = keyed();
  let attempt = 0;
  const fetcher = kis(
    () => ok({ output: {} }),
    () =>
      ++attempt === 1 ? jsonResponse({ error_code: 'EGW00133' }, 403) : token(),
  );
  const first = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(first, {
    status: 429,
    error: 'provider_rate_limited',
    providerAttempts: 1,
  });
  // The failure is not cached.
  const second = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.equal(second.status, 200);
});

test('the per-second call limit is provider_rate_limited', async () => {
  const { store } = keyed();
  const fetcher = kis(() =>
    jsonResponse({ rt_cd: '1', msg_cd: 'EGW00201', msg1: 'limit' }, 500),
  );
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 429,
    error: 'provider_rate_limited',
    providerAttempts: 2,
  });
});

test('a business error never reaches the client', async () => {
  const { store } = keyed();
  const fetcher = kis(() =>
    jsonResponse({ rt_cd: '1', msg_cd: 'OPSQ0002', msg1: 'account 12345678' }),
  );
  const result = await run('kis.get_balance', {}, store, fetcher);
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 2,
  });
  assert.ok(!JSON.stringify(result).includes('12345678'));
});

test('a network failure is provider_unavailable', async () => {
  const { store } = keyed();
  const fetcher = scriptedFetcher(() => new TypeError('network down'));
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
});

test('without a saved key nothing is sent', async () => {
  const { store } = keyed();
  const fetcher = kis(() => ok({}));
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    { ...store, get: async () => null },
    fetcher,
  );
  assert.equal(result.status, 503);
  assert.equal(result.error, 'provider_not_configured');
  assert.equal(result.providerAttempts, 0);
  assert.equal(fetcher.calls.length, 0);
});

test('malformed account fields or mode are as good as no key', async () => {
  for (const patch of [
    { accountNumber: '1234' },
    { productCode: '1' },
    { mode: 'demo' },
    { appKey: '' },
  ]) {
    const { secrets } = keyed();
    const fetcher = kis(() => ok({}));
    const result = await run(
      'kis.get_price',
      { ticker: '005930' },
      { get: async () => ({ secrets: { ...secrets, ...patch } }) },
      fetcher,
    );
    assert.equal(
      result.error,
      'provider_not_configured',
      JSON.stringify(patch),
    );
    assert.equal(fetcher.calls.length, 0);
  }
});

test('paper mode uses the paper host and V tr_ids for account calls only', async () => {
  const { store } = keyed('paper');
  const fetcher = kis(() =>
    ok({ output1: [], output2: [{ dnca_tot_amt: '1' }] }),
  );
  await run('kis.get_balance', {}, store, fetcher);
  await run('kis.get_price', { ticker: '005930' }, store, fetcher);
  assert.equal(fetcher.calls[0].url, `${PAPER}/oauth2/tokenP`);
  const [balance, price] = apiCalls(fetcher);
  assert.equal(new URL(balance.url).origin, PAPER);
  assert.equal(balance.init.headers.tr_id, 'VTTC8434R');
  assert.equal(price.init.headers.tr_id, 'FHKST01010100');
});

test('get_balance sends the account and returns holdings and summary', async () => {
  const { store } = keyed();
  const fetcher = kis(() =>
    ok({ output1: [{ pdno: '005930' }], output2: [{ tot_evlu_amt: '9' }] }),
  );
  const result = await run('kis.get_balance', {}, store, fetcher);
  assert.deepEqual(result.data, {
    holdings: [{ pdno: '005930' }],
    summary: [{ tot_evlu_amt: '9' }],
  });
  const [call] = apiCalls(fetcher);
  const params = new URL(call.url).searchParams;
  assert.equal(params.get('CANO'), '12345678');
  assert.equal(params.get('ACNT_PRDT_CD'), '01');
  assert.equal(call.init.headers.tr_id, 'TTTC8434R');
  assertMatchesSchema(
    tools.find((tool) => tool.id === 'kis.get_balance').outputSchema,
    result.data,
  );
});

test('get_daily_prices maps period and adjustment', async () => {
  const { store } = keyed();
  const fetcher = kis(() => ok({ output: [{ stck_clpr: '1' }] }));
  const result = await run(
    'kis.get_daily_prices',
    { ticker: '005930', period: 'week', adjusted: false },
    store,
    fetcher,
  );
  assert.deepEqual(result.data, { items: [{ stck_clpr: '1' }] });
  const params = new URL(apiCalls(fetcher)[0].url).searchParams;
  assert.equal(params.get('FID_PERIOD_DIV_CODE'), 'W');
  assert.equal(params.get('FID_ORG_ADJ_PRC'), '0');
  assert.equal(apiCalls(fetcher)[0].init.headers.tr_id, 'FHKST01010400');
});

test('get_buying_power asks at market without a price and at a limit with one', async () => {
  const { store } = keyed();
  const fetcher = kis(() => ok({ output: { ord_psbl_cash: '5' } }));
  await run('kis.get_buying_power', { ticker: '005930' }, store, fetcher);
  await run(
    'kis.get_buying_power',
    { ticker: '005930', price: 70000 },
    store,
    fetcher,
  );
  const [market, limit] = apiCalls(fetcher).map(
    (call) => new URL(call.url).searchParams,
  );
  assert.deepEqual(
    [market.get('ORD_DVSN'), market.get('ORD_UNPR')],
    ['01', ''],
  );
  assert.deepEqual(
    [limit.get('ORD_DVSN'), limit.get('ORD_UNPR')],
    ['00', '70000'],
  );
  assert.equal(apiCalls(fetcher)[0].init.headers.tr_id, 'TTTC8908R');
});

test('list_orders picks the recent or the older tr_id by start date', async () => {
  const { store } = keyed();
  const fetcher = kis(() =>
    ok({ output1: [{ odno: '1' }], output2: { x: '1' } }),
  );
  const recent = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const result = await run(
    'kis.list_orders',
    { start_date: recent, end_date: today, side: 'buy', status: 'filled' },
    store,
    fetcher,
  );
  await run(
    'kis.list_orders',
    { start_date: '2020-01-02', end_date: '2020-02-03' },
    store,
    fetcher,
  );
  assert.deepEqual(result.data, {
    items: [{ odno: '1' }],
    summary: { x: '1' },
  });
  const [first, second] = apiCalls(fetcher);
  const params = new URL(first.url).searchParams;
  assert.equal(params.get('INQR_STRT_DT'), recent.replaceAll('-', ''));
  assert.equal(params.get('SLL_BUY_DVSN_CD'), '02');
  assert.equal(params.get('CCLD_DVSN'), '01');
  assert.equal(first.init.headers.tr_id, 'TTTC0081R');
  assert.equal(second.init.headers.tr_id, 'CTSC9215R');
});

test('invalid input is refused before any request', async () => {
  const bad = [
    ['kis.get_price', {}],
    ['kis.get_price', { ticker: '5930' }],
    ['kis.get_price', { ticker: 123456 }],
    ['kis.get_price', { ticker: ['005930'] }],
    [
      'kis.list_orders',
      { start_date: '2026-03-01', end_date: '2026-03-02', ticker: 5930 },
    ],
    ['kis.get_price', { ticker: '005930', extra: 1 }],
    ['kis.get_daily_prices', { ticker: '005930', period: 'year' }],
    ['kis.get_daily_prices', { ticker: '005930', adjusted: 'yes' }],
    ['kis.get_balance', { ticker: '005930' }],
    ['kis.get_buying_power', { ticker: '005930', price: 0 }],
    ['kis.get_buying_power', { ticker: '005930', price: 1.5 }],
    ['kis.list_orders', { start_date: '2026-02-30', end_date: '2026-03-01' }],
    ['kis.list_orders', { start_date: '2026-03-02', end_date: '2026-03-01' }],
    [
      'kis.list_orders',
      { start_date: '2026-03-01', end_date: '2026-03-02', side: 'x' },
    ],
    ['kis.list_orders', { start_date: '2026-03-01' }],
  ];
  for (const [id, input] of bad) {
    const { store } = keyed();
    const fetcher = kis(() => ok({}));
    const result = await run(id, input, store, fetcher);
    assert.equal(result.status, 400, JSON.stringify([id, input]));
    assert.equal(fetcher.calls.length, 0);
  }
  assert.equal(parseKisInput('kis.nope', {}), null);
});

test('credentials that differ only where a separator would sit do not share a token', async () => {
  const mk = (appKey, appSecret) => ({
    get: async () => ({
      secrets: {
        appKey,
        appSecret,
        accountNumber: '12345678',
        productCode: '01',
        mode: 'real',
      },
    }),
  });
  let issued = 0;
  const fetcher = kis(
    () => ok({ output: {} }),
    () => token(`tok-${++issued}`),
  );
  await run('kis.get_price', { ticker: '005930' }, mk('sep|a|b', 'c'), fetcher);
  await run('kis.get_price', { ticker: '005930' }, mk('sep|a', 'b|c'), fetcher);
  assert.equal(issued, 2);
  const auth = apiCalls(fetcher).map((call) => call.init.headers.authorization);
  assert.deepEqual(auth, ['Bearer tok-1', 'Bearer tok-2']);
});

test('calls refused together renew the token once', async () => {
  const { store } = keyed();
  let issued = 0;
  const fetcher = kis(
    (url, init) =>
      init.headers.authorization === 'Bearer tok-1'
        ? jsonResponse({ msg_cd: 'EGW00123' }, 500)
        : ok({ output: {} }),
    () => token(`tok-${++issued}`),
  );
  const results = await Promise.all(
    ['005930', '000660', '035720'].map((ticker) =>
      run('kis.get_price', { ticker }, store, fetcher),
    ),
  );
  assert.deepEqual(
    results.map((result) => result.status),
    [200, 200, 200],
  );
  assert.equal(issued, 2); // the first token and one replacement
});

const KEY = {
  appKey: 'PSkey-abort',
  appSecret: 'secret-value',
  accountNumber: '12345678',
  productCode: '01',
  mode: 'real',
};

test('the token cache cancelling an issue aborts the token request', async () => {
  const controller = new AbortController();
  let seen;
  const fetcher = (url, init) =>
    new Promise((_, reject) => {
      seen = init.signal;
      init.signal.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      );
    });
  const tokens = {
    issue: (issue) => issue({ signal: controller.signal }),
    drop: async () => false,
  };
  const running = runKis(
    'kis.get_price',
    { ticker: '005930' },
    KEY,
    fetcher,
    tokens,
  );
  setTimeout(() => controller.abort(), 20);
  assert.deepEqual(await running, {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
  assert.equal(seen.aborted, true);
});

test('a storage error from the token cache propagates instead of becoming a tool result', async () => {
  const failure = Object.assign(new Error('connection refused'), {
    code: '57P01',
    detail: 'secret-detail',
  });
  const tokens = {
    issue: async () => {
      throw failure;
    },
    drop: async () => false,
  };
  await assert.rejects(
    runKis('kis.get_price', { ticker: '005930' }, KEY, fetch, tokens),
    (error) => error === failure,
  );
});

test('a storage error while dropping a refused token propagates, not provider_unavailable', async () => {
  const failure = new Error('connection refused');
  const tokens = {
    issue: async () => 'tok',
    drop: async () => {
      throw failure;
    },
  };
  const fetcher = async () => jsonResponse({ msg_cd: 'EGW00121' }, 401);
  await assert.rejects(
    runKis('kis.get_price', { ticker: '005930' }, KEY, fetcher, tokens),
    (error) => error === failure,
  );
});

test('a saved mode is matched without case or surrounding spaces', async () => {
  for (const mode of ['Real', ' real ', 'PAPER']) {
    const { store } = keyed(mode);
    const fetcher = kis(() => ok({ output: {} }));
    const result = await run(
      'kis.get_price',
      { ticker: '005930' },
      store,
      fetcher,
    );
    assert.equal(result.status, 200, mode);
    const host = mode.trim().toLowerCase() === 'real' ? REAL : PAPER;
    assert.equal(fetcher.calls[0].url, `${host}/oauth2/tokenP`);
  }
});

test('providerAttempts counts every request: token, call and the retry after a refused token', async () => {
  const { store } = keyed();
  let reads = 0;
  let issued = 0;
  const fetcher = kis(
    () =>
      ++reads === 1
        ? jsonResponse({ rt_cd: '1', msg_cd: 'EGW00123' }, 500)
        : ok({ output: { stck_prpr: '1' } }),
    () => token(`tok-${++issued}`),
  );
  const result = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.equal(fetcher.calls.length, 4); // issue, call, issue, call
  assert.equal(result.providerAttempts, 4);
  // A cached token costs the next call one request only.
  const again = await run(
    'kis.get_price',
    { ticker: '005930' },
    store,
    fetcher,
  );
  assert.equal(again.providerAttempts, 1);
});

test('the three-month cutoff clamps to the last day of the target month', () => {
  // 12:00 KST is 03:00 UTC the same day.
  const cutoff = (iso) => threeMonthsAgoInKorea(Date.parse(iso));
  assert.equal(cutoff('2026-05-31T03:00:00Z'), '2026-02-28');
  assert.equal(cutoff('2024-05-31T03:00:00Z'), '2024-02-29');
  assert.equal(cutoff('2026-03-31T03:00:00Z'), '2025-12-31');
  assert.equal(cutoff('2026-08-15T03:00:00Z'), '2026-05-15');
});
