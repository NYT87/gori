import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  checkIntegration,
  checkWebOnly,
  fakeFetch,
} from '@gorihq/integration-kit/test';
import naver from '../src/index.js';

const secrets = {
  applicationId: 'aaaabbbbcccc',
  applicationSecret: '$2a$10$abcdefghijklmnopqrstuv',
};
const tools = Object.fromEntries(naver.tools.map((tool) => [tool.id, tool]));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
// Answers the token endpoint, and every other URL with `api`.
const server = (api) =>
  fakeFetch((url, init) =>
    String(url).endsWith('/v1/oauth2/token')
      ? { access_token: 'tok-1', expires_in: 10800, token_type: 'Bearer' }
      : api(url, init),
  );
const call = (id, input, fetch, tokens, s = secrets) => {
  const parsed = tools[id].parse(input);
  assert.ok(parsed, `parse ${id}`);
  return tools[id].run({ input: parsed, secrets: s, fetch, tokens });
};
const memoryTokens = () => {
  const state = { token: null, issued: 0, dropped: [], expires: [] };
  return Object.assign(state, {
    get: async () => state.token,
    drop: async (token) => {
      state.dropped.push(token);
      if (state.token === token) state.token = null;
    },
    issue: async (issue) => {
      if (state.token) return state.token;
      state.issued += 1;
      const { token, expires } = await issue({});
      state.token = token;
      state.expires.push(expires);
      return token;
    },
  });
};

const ORDER = {
  order: {
    orderId: '2026010100001',
    orderDate: '2026-01-01T10:00:00.0+09:00',
    ordererName: '구매자',
    ordererTel: '010-1111-2222',
    ordererNo: '999',
    individualCustomUniqueCode: 'P123456789012',
    oneTimeCertificationNo: '1234',
  },
  productOrder: {
    productOrderId: '2026010100001-1',
    productOrderStatus: 'PAYED',
    claimType: null,
    productName: '상품',
    productOption: '색상: 빨강',
    quantity: 2,
    unitPrice: 5000,
    totalPaymentAmount: 10000,
    shippingAddress: {
      name: '수령인',
      tel1: '010-3333-4444',
      baseAddress: '서울시 어딘가',
      detailedAddress: '101호',
      zipCode: '04000',
      latitude: 37.5,
      longitude: 127,
      entryMethodContent: '공동현관 1234',
    },
  },
  delivery: {
    deliveryCompany: 'CJGLS',
    trackingNumber: '123',
    deliveryStatus: 'DELIVERING',
  },
};
const DROPPED = [
  'ordererNo',
  'individualCustomUniqueCode',
  'oneTimeCertificationNo',
  'latitude',
  'longitude',
  'entryMethodContent',
];
const PERSONAL = [
  '구매자',
  '010-1111-2222',
  '수령인',
  '010-3333-4444',
  '서울시',
];

test('the integration passes core checks and uses Web APIs only', () => {
  checkIntegration(naver);
  assert.equal(naver.kind, 'own_key_only');
  assert.ok(naver.tools.every((tool) => tool.access === 'read'));
  checkWebOnly(import.meta.resolve('../src/index.js'));
});

test("signs the token request as Naver's docs do", async () => {
  const sign = btoa(
    bcrypt.hashSync(
      'aaaabbbbcccc_1643961623299',
      '$2a$10$abcdefghijklmnopqrstuv',
    ),
  );
  assert.equal(
    sign,
    'JDJhJDEwJGFiY2RlZmdoaWprbG1ub3BxcnN0dXVCVldZSk42T0VPdEx1OFY0cDQxa2IuTnpVaUEzbmsy',
  );
  const fetch = server(() => ({ contents: [] }));
  await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00+09:00' },
    fetch,
  );
  const [token] = fetch.calls;
  assert.equal(
    token.url,
    'https://api.commerce.naver.com/external/v1/oauth2/token',
  );
  assert.equal(
    token.headers['content-type'],
    'application/x-www-form-urlencoded',
  );
  const form = new URLSearchParams(token.body);
  assert.equal(form.get('client_id'), 'aaaabbbbcccc');
  assert.equal(form.get('grant_type'), 'client_credentials');
  assert.equal(form.get('type'), 'SELF');
  const stamp = Number(form.get('timestamp'));
  assert.ok(stamp < Date.now() && stamp > Date.now() - 10000);
  assert.equal(
    form.get('client_secret_sign'),
    btoa(bcrypt.hashSync(`aaaabbbbcccc_${stamp}`, secrets.applicationSecret)),
  );
});

test('caches the token for expires_in minus 60 seconds', async () => {
  const tokens = memoryTokens();
  const fetch = server(() => ({ contents: [] }));
  const input = { from: '2026-01-01T00:00:00+09:00' };
  const before = Date.now();
  await call('naver_commerce.list_orders', input, fetch, tokens);
  await call('naver_commerce.list_orders', input, fetch, tokens);
  assert.equal(tokens.issued, 1);
  assert.equal(fetch.calls.filter((c) => c.url.endsWith('/token')).length, 1);
  assert.ok(Math.abs(tokens.expires[0] - (before + 10740000)) < 5000);
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer tok-1');
});

test('on 401 GW.AUTHN drops the token, issues another and retries once', async () => {
  const tokens = memoryTokens();
  let apiCalls = 0;
  const fetch = server(() =>
    ++apiCalls === 1 ? json({ code: 'GW.AUTHN' }, 401) : { contents: [] },
  );
  const result = await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00+09:00' },
    fetch,
    tokens,
  );
  assert.equal(result.status, 200);
  assert.deepEqual(tokens.dropped, ['tok-1']);
  assert.equal(tokens.issued, 2);
  assert.equal(result.providerAttempts, 4);
  const again = server(() => json({ code: 'GW.AUTHN' }, 401));
  const second = await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00+09:00' },
    again,
    memoryTokens(),
  );
  // Refused again with a fresh token: the API group is missing.
  assert.equal(second.error, 'provider_key_not_approved');
  assert.equal(again.calls.filter((c) => !c.url.endsWith('/token')).length, 2);
});

test('list_orders sends Korea-time bounds and drops fields outside the allowlist', async () => {
  const body = {
    data: {
      contents: [{ productOrderId: 'x', content: ORDER }],
      pagination: { page: 1, size: 100, hasNext: false },
    },
  };
  const fetch = server(() => body);
  const result = await call(
    'naver_commerce.list_orders',
    {
      from: '2026-01-01T00:00:00Z',
      statuses: ['PAYED', 'DELIVERING'],
      page_size: 50,
    },
    fetch,
  );
  const url = new URL(fetch.calls[1].url);
  assert.equal(url.pathname, '/external/v1/pay-order/seller/product-orders');
  assert.equal(url.searchParams.get('from'), '2026-01-01T09:00:00.000+09:00');
  assert.equal(url.searchParams.get('to'), '2026-01-02T09:00:00.000+09:00');
  assert.equal(
    url.searchParams.get('productOrderStatuses'),
    'PAYED,DELIVERING',
  );
  assert.equal(url.searchParams.get('pageSize'), '50');
  assert.equal(result.status, 200);
  const text = JSON.stringify(result.data);
  for (const field of [...DROPPED, ...PERSONAL])
    assert.ok(!text.includes(field), field);
  assert.equal(result.data.items[0].productOrder.productName, '상품');
  assert.equal(result.data.items[0].delivery.trackingNumber, '123');
  assert.equal(result.data.pagination.hasNext, false);
});

test('get_product_orders posts the ids; recipient data only with include_recipient', async () => {
  const fetch = server(() => ({ data: [ORDER] }));
  const result = await call(
    'naver_commerce.get_product_orders',
    {
      product_order_ids: ['2026010100001-1'.replace('-', '')],
      include_recipient: true,
    },
    fetch,
  );
  assert.equal(fetch.calls[1].method, 'POST');
  assert.deepEqual(JSON.parse(fetch.calls[1].body), {
    productOrderIds: ['20260101000011'],
  });
  assert.equal(
    new URL(fetch.calls[1].url).pathname,
    '/external/v1/pay-order/seller/product-orders/query',
  );
  const text = JSON.stringify(result.data);
  for (const field of PERSONAL) assert.ok(text.includes(field), field);
  for (const field of DROPPED) assert.ok(!text.includes(field), field);
  const plain = await call(
    'naver_commerce.get_product_orders',
    { product_order_ids: ['1'] },
    server(() => ({ data: [ORDER] })),
  );
  for (const field of PERSONAL)
    assert.ok(!JSON.stringify(plain.data).includes(field));
});

const INQUIRY = {
  inquiryNo: 7,
  title: '배송 문의',
  inquiryContent: '언제 오나요',
  customerName: '홍길동',
  customerId: 'hong',
  answered: false,
};
test('list_customer_inquiries drops the customer unless include_recipient', async () => {
  const fetch = server(() => ({
    content: [INQUIRY],
    totalElements: 1,
    page: 1,
  }));
  const input = {
    start_date: '2026-01-01',
    end_date: '2026-01-31',
    answered: false,
  };
  const result = await call(
    'naver_commerce.list_customer_inquiries',
    input,
    fetch,
  );
  const url = new URL(fetch.calls[1].url);
  assert.equal(url.pathname, '/external/v1/pay-user/inquiries');
  assert.equal(url.searchParams.get('startSearchDate'), '2026-01-01');
  assert.equal(url.searchParams.get('answered'), 'false');
  assert.equal(url.searchParams.get('size'), '20');
  const text = JSON.stringify(result.data);
  assert.ok(text.includes('언제 오나요'));
  assert.ok(!text.includes('홍길동') && !text.includes('hong'));
  const named = await call(
    'naver_commerce.list_customer_inquiries',
    { ...input, include_recipient: true },
    server(() => ({ content: [INQUIRY] })),
  );
  assert.ok(JSON.stringify(named.data).includes('홍길동'));
  assert.ok(!JSON.stringify(named.data).includes('"hong"'));
});

test('list_product_qnas converts the dates and keeps the masked writer only', async () => {
  const fetch = server(() => ({
    contents: [
      {
        questionId: 1,
        question: 'q',
        answer: 'a',
        maskedWriterId: 'ab****',
        writerId: 'abcd',
      },
    ],
    page: 1,
    totalElements: 1,
  }));
  const result = await call(
    'naver_commerce.list_product_qnas',
    { start_date: '2026-01-01', end_date: '2026-01-31', page_size: 10 },
    fetch,
  );
  const url = new URL(fetch.calls[1].url);
  assert.equal(url.pathname, '/external/v1/contents/qnas');
  assert.equal(
    url.searchParams.get('fromDate'),
    '2026-01-01T00:00:00.000+09:00',
  );
  assert.equal(url.searchParams.get('toDate'), '2026-01-31T23:59:59.999+09:00');
  assert.deepEqual(result.data.items, [
    { questionId: 1, question: 'q', answer: 'a', maskedWriterId: 'ab****' },
  ]);
});

test('rejects invalid input', () => {
  const orders = tools['naver_commerce.list_orders'];
  const from = '2026-01-01T00:00:00+09:00';
  for (const bad of [
    {},
    { from: '2026-01-01' },
    { from: 'nope' },
    { from, to: '2026-01-02T00:00:01+09:00' },
    { from, to: '2025-12-31T00:00:00+09:00' },
    { from, statuses: ['BOGUS'] },
    { from, page_size: 301 },
    { from, page: 0 },
    { from, include_recipient: 'yes' },
    { from, extra: 1 },
  ])
    assert.equal(orders.parse(bad), null, JSON.stringify(bad));
  assert.ok(orders.parse({ from, to: '2026-01-02T00:00:00+09:00' }));
  const detail = tools['naver_commerce.get_product_orders'];
  assert.equal(detail.parse({ product_order_ids: [] }), null);
  assert.equal(detail.parse({ product_order_ids: ['a'] }), null);
  assert.equal(detail.parse({ product_order_ids: Array(301).fill('1') }), null);
  assert.ok(detail.parse({ product_order_ids: Array(300).fill('1') }));
  const inquiries = tools['naver_commerce.list_customer_inquiries'];
  assert.equal(
    inquiries.parse({ start_date: '2026-02-31', end_date: '2026-03-01' }),
    null,
  );
  assert.equal(
    inquiries.parse({ start_date: '2026-03-02', end_date: '2026-03-01' }),
    null,
  );
  assert.equal(
    inquiries.parse({
      start_date: '2026-03-01',
      end_date: '2026-03-02',
      page_size: 5,
    }),
    null,
  );
  const qnas = tools['naver_commerce.list_product_qnas'];
  assert.equal(
    qnas.parse({
      start_date: '2026-03-01',
      end_date: '2026-03-02',
      include_recipient: true,
    }),
    null,
  );
});

test('without credentials nothing is sent', async () => {
  const fetch = server(() => ({}));
  for (const s of [{}, { applicationId: 'a' }, { applicationSecret: 's' }]) {
    const result = await call(
      'naver_commerce.list_orders',
      { from: '2026-01-01T00:00:00Z' },
      fetch,
      undefined,
      s,
    );
    assert.deepEqual(result, {
      status: 503,
      error: 'provider_not_configured',
      providerAttempts: 0,
    });
  }
  assert.equal(fetch.calls.length, 0);
});

test('a secret that is not a bcrypt salt is provider_key_invalid without a request', async () => {
  const fetch = server(() => ({}));
  const result = await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00Z' },
    fetch,
    undefined,
    { applicationId: 'a', applicationSecret: 'plain' },
  );
  assert.deepEqual(result, {
    status: 403,
    error: 'provider_key_invalid',
    providerAttempts: 0,
  });
  assert.equal(fetch.calls.length, 0);
  // A huge cost would block the server for hours: refused before hashing.
  const costly = await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00Z' },
    fetch,
    undefined,
    { applicationId: 'a', applicationSecret: '$2a$31$abcdefghijklmnopqrstuv' },
  );
  assert.equal(costly.error, 'provider_key_invalid');
  assert.equal(fetch.calls.length, 0);
});

test('maps failures to stable codes and never forwards the body', async () => {
  const input = { from: '2026-01-01T00:00:00Z' };
  const api = async (response) => {
    const result = await call(
      'naver_commerce.list_orders',
      input,
      server(() => response),
    );
    assert.ok(!JSON.stringify(result).includes('LEAK'));
    return [result.status, result.error];
  };
  assert.deepEqual(
    await api(json({ code: 'GW.IP_NOT_ALLOWED', message: 'LEAK' }, 403)),
    [403, 'provider_ip_blocked'],
  );
  assert.deepEqual(
    await api(json({ code: 'GW.RATE_LIMIT', message: 'LEAK' }, 429)),
    [429, 'provider_rate_limited'],
  );
  assert.deepEqual(
    await api(json({ code: 'GW.QUOTA_LIMIT', message: 'LEAK' }, 429)),
    [429, 'provider_rate_limited'],
  );
  assert.deepEqual(
    await api(json({ code: 'GW.NOT_ALLOWED', message: 'LEAK' }, 403)),
    [403, 'provider_key_not_approved'],
  );
  assert.deepEqual(await api(json({ message: 'LEAK' }, 500)), [
    502,
    'provider_error',
  ]);
  assert.deepEqual(await api(new Response('LEAK', { status: 200 })), [
    502,
    'provider_error',
  ]);
  assert.deepEqual(await api(new Error('LEAK')), [502, 'provider_unavailable']);
  const token = async (response) => {
    const result = await call(
      'naver_commerce.list_orders',
      input,
      fakeFetch(() => response),
    );
    return [result.status, result.error];
  };
  assert.deepEqual(await token(json({ code: 'GW.IP_NOT_ALLOWED' }, 403)), [
    403,
    'provider_ip_blocked',
  ]);
  assert.deepEqual(await token(json({ code: 'GW.AUTHN' }, 401)), [
    403,
    'provider_key_invalid',
  ]);
  assert.deepEqual(await token(json({ message: 'LEAK' }, 400)), [
    403,
    'provider_key_invalid',
  ]);
  assert.deepEqual(await token(json({ code: 'GW.RATE_LIMIT' }, 429)), [
    429,
    'provider_rate_limited',
  ]);
  assert.deepEqual(await token(json({ nothing: 1 }, 200)), [
    502,
    'provider_error',
  ]);
  assert.deepEqual(await token(new Error('down')), [
    502,
    'provider_unavailable',
  ]);
});

test('a request that gets no answer times out as provider_unavailable', async () => {
  const fetch = server(() => ({ contents: [] }));
  await call(
    'naver_commerce.list_orders',
    { from: '2026-01-01T00:00:00Z' },
    fetch,
  );
  assert.equal(fetch.calls.length, 2);
  const timeout = server(
    (_url, init) =>
      new Promise((_, reject) =>
        init.signal.addEventListener('abort', () => reject(init.signal.reason)),
      ),
  );
  const original = AbortSignal.timeout;
  AbortSignal.timeout = () => original.call(AbortSignal, 20);
  try {
    const result = await call(
      'naver_commerce.list_orders',
      { from: '2026-01-01T00:00:00Z' },
      timeout,
    );
    assert.deepEqual(result, {
      status: 502,
      error: 'provider_unavailable',
      providerAttempts: 2,
    });
  } finally {
    AbortSignal.timeout = original;
  }
});
