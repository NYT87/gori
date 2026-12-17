import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { checkIntegration, fakeFetch } from '@gorihq/integration-kit/test';
import coupang from '../src/index.js';
import { authorization } from '../src/api.js';

const secrets = {
  accessKey: 'access-key-1',
  secretKey: 'secret-key-1',
  vendorId: 'A00012345',
};
const tools = Object.fromEntries(coupang.tools.map((tool) => [tool.id, tool]));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const call = (id, input, fetch, s = secrets) => {
  const parsed = tools[id].parse(input);
  assert.ok(parsed, `parse ${id}`);
  return tools[id].run({ input: parsed, secrets: s, fetch });
};
const ok = (data, extra = {}) => ({ code: 200, message: 'OK', data, ...extra });
const BASE = 'https://api-gateway.coupang.com';
const ORDERS = '/v2/providers/openapi/apis/api/v5/vendors/A00012345';

const ORDER = {
  shipmentBoxId: 642538,
  orderId: 2000012345,
  orderedAt: '2026-01-01T10:00:00',
  paidAt: '2026-01-01T10:01:00',
  status: 'ACCEPT',
  shippingPrice: 2500,
  deliveryCompanyName: 'CJ',
  invoiceNumber: '1234567',
  orderer: { name: '구매자', email: 'a@b.c', safeNumber: '0504-111-2222' },
  receiver: {
    name: '수령인',
    safeNumber: '0504-333-4444',
    receiverNumber: '010-3333-4444',
    addr1: '서울시 어딘가',
    addr2: '101호',
    postCode: '04000',
  },
  parcelPrintMessage: '문 앞에 두세요 010-9999-8888',
  overseaShippingInfoDto: { personalCustomsClearanceCode: 'P123456789012' },
  orderItems: [
    {
      sellerProductId: 1,
      productId: 11,
      vendorItemId: 111,
      vendorItemName: '상품 A',
      shippingCount: 2,
      cancelCount: 0,
      salesPrice: { units: '5000', nanos: 500000000 },
      orderPrice: 10000,
      externalVendorSkuCode: 'SKU-1',
      invoiceNumber: 'x',
      receiver: { name: '또 수령인' },
    },
  ],
};
const PII = [
  '구매자',
  '수령인',
  '0504',
  '010-',
  '서울시',
  '04000',
  '문 앞에',
  'P1234567890',
  'a@b.c',
];
const noPii = (value) => {
  const text = JSON.stringify(value);
  for (const needle of PII) assert.ok(!text.includes(needle), needle);
  for (const key of ['orderer', 'receiver', 'addr1', 'postCode', 'safeNumber'])
    assert.ok(!text.includes(`"${key}"`), key);
};

test('checkIntegration accepts the integration', () => {
  checkIntegration(coupang);
  assert.equal(coupang.kind, 'own_key_only');
  assert.ok(coupang.tools.every((tool) => tool.access === 'read'));
});

test('the signature matches a vector computed with node:crypto, and the header is shaped as documented', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: Date.UTC(2026, 0, 5, 15, 30, 22),
  });
  const fetch = fakeFetch(() => ok([ORDER]));
  await call(
    'coupang.list_orders',
    {
      created_from: '2026-01-01',
      created_to: '2026-01-05',
      status: 'ACCEPT',
    },
    fetch,
  );
  const { url, headers, method } = fetch.calls[0];
  const query =
    'createdAtFrom=2026-01-01%2B09:00&createdAtTo=2026-01-05%2B09:00&status=ACCEPT&maxPerPage=50';
  assert.equal(method, 'GET');
  assert.equal(url, `${BASE}${ORDERS}/ordersheets?${query}`);
  const date = '260105T153022Z';
  const signature = createHmac('sha256', 'secret-key-1')
    .update(`${date}GET${ORDERS}/ordersheets${query}`)
    .digest('hex');
  assert.equal(
    headers.authorization,
    `CEA algorithm=HmacSHA256, access-key=access-key-1, signed-date=${date}, signature=${signature}`,
  );
  // A fixed vector, so a change to the message layout cannot pass by mirroring itself.
  assert.equal(
    await authorization('a', 'k', 'GET', '/p/', 'a=b'),
    'CEA algorithm=HmacSHA256, access-key=a, signed-date=260105T153022Z, signature=6730b12e54a15146fc589e35a5e5cdb51f56fb16c09a028e001dea50886bb970',
  );
});

test('list_orders: allowlisted output, no personal data, money kept as sent', async () => {
  const fetch = fakeFetch(() => ok([ORDER], { nextToken: 'abc123' }));
  const result = await call(
    'coupang.list_orders',
    {
      created_from: '2026-01-01',
      created_to: '2026-01-31',
      status: 'ACCEPT',
      max_per_page: 10,
      next_token: 'prev1',
    },
    fetch,
  );
  assert.equal(result.status, 200);
  assert.equal(result.providerAttempts, 1);
  assert.match(fetch.calls[0].url, /maxPerPage=10&nextToken=prev1$/);
  const [item] = result.data.items;
  assert.deepEqual(Object.keys(item), [
    'shipmentBoxId',
    'orderId',
    'orderedAt',
    'paidAt',
    'status',
    'shippingPrice',
    'deliveryCompanyName',
    'invoiceNumber',
    'items',
  ]);
  assert.deepEqual(item.items[0], {
    sellerProductId: 1,
    productId: 11,
    vendorItemId: 111,
    vendorItemName: '상품 A',
    shippingCount: 2,
    cancelCount: 0,
    salesPrice: { units: '5000', nanos: 500000000 },
    orderPrice: 10000,
    externalVendorSkuCode: 'SKU-1',
  });
  assert.equal(result.data.pagination.next_token, 'abc123');
  noPii(result.data);
});

test('a numeric nextToken is returned as a string that parse accepts', async () => {
  const result = await call(
    'coupang.list_products',
    {},
    fakeFetch(() => ok([], { nextToken: 2 })),
  );
  const { next_token } = result.data.pagination;
  assert.equal(next_token, '2');
  assert.ok(tools['coupang.list_products'].parse({ next_token }));
});

test('get_order: path, array or object data, no personal data', async () => {
  for (const data of [[ORDER], ORDER]) {
    const fetch = fakeFetch(() => ok(data));
    const result = await call(
      'coupang.get_order',
      { shipment_box_id: '642538' },
      fetch,
    );
    assert.equal(fetch.calls[0].url, `${BASE}${ORDERS}/ordersheets/642538`);
    assert.equal(result.data.items.length, 1);
    assert.equal(result.data.items[0].shipmentBoxId, 642538);
    noPii(result.data);
  }
});

test('list_products: request URL and output', async () => {
  const fetch = fakeFetch(() =>
    ok(
      [
        {
          sellerProductId: 1,
          sellerProductName: '상품',
          statusName: '승인완료',
          brand: 'B',
          createdAt: '2026-01-01T00:00:00',
          vendorId: 'A00012345',
          mdName: 'MD 이름',
        },
      ],
      { nextToken: '' },
    ),
  );
  const result = await call(
    'coupang.list_products',
    { status: 'APPROVED', seller_product_name: '상 품&', max_per_page: 20 },
    fetch,
  );
  assert.equal(
    fetch.calls[0].url,
    `${BASE}/v2/providers/seller_api/apis/api/v1/marketplace/seller-products?vendorId=A00012345&maxPerPage=20&sellerProductName=%EC%83%81%20%ED%92%88%26&status=APPROVED`,
  );
  assert.deepEqual(result.data.items, [
    {
      sellerProductId: 1,
      sellerProductName: '상품',
      brand: 'B',
      statusName: '승인완료',
      createdAt: '2026-01-01T00:00:00',
    },
  ]);
  assert.deepEqual(result.data.pagination, {});
});

const INQUIRY = {
  inquiryId: 7,
  sellerProductId: 1,
  vendorItemId: 111,
  content: '언제 오나요?',
  inquiryAt: '2026-01-01 10:00:00',
  orderIds: [2000012345],
  buyerPhone: '010-1234-5678',
  buyerEmail: 'a@b.c',
  commentDtoList: [
    {
      inquiryCommentId: 9,
      inquiryId: 7,
      content: '내일 갑니다',
      inquiryCommentAt: '2026-01-02 10:00:00',
      replyBy: '담당자 이름',
    },
  ],
};

test('list_inquiries: request URL, answers, no buyer phone or email', async () => {
  const fetch = fakeFetch(() =>
    ok({
      content: [INQUIRY],
      pagination: { currentPage: 1, totalPages: 3, countPerPage: 50 },
    }),
  );
  const result = await call(
    'coupang.list_inquiries',
    { start_date: '2026-01-01', end_date: '2026-01-08' },
    fetch,
  );
  assert.equal(
    fetch.calls[0].url,
    `${BASE}${ORDERS}/onlineInquiries?vendorId=A00012345&inquiryStartAt=2026-01-01&inquiryEndAt=2026-01-08&answeredType=ALL&pageSize=50&pageNum=1`,
  );
  assert.deepEqual(result.data.items[0], {
    inquiryId: 7,
    sellerProductId: 1,
    vendorItemId: 111,
    content: '언제 오나요?',
    inquiryAt: '2026-01-01 10:00:00',
    orderIds: [2000012345],
    answers: [
      {
        inquiryCommentId: 9,
        inquiryId: 7,
        content: '내일 갑니다',
        inquiryCommentAt: '2026-01-02 10:00:00',
      },
    ],
  });
  assert.deepEqual(result.data.pagination, {
    currentPage: 1,
    totalPages: 3,
    countPerPage: 50,
  });
  const text = JSON.stringify(result.data);
  for (const needle of ['010-1234', 'a@b.c', '담당자', 'buyer'])
    assert.ok(!text.includes(needle), needle);
});

test('list_call_center_inquiries: request URL and output', async () => {
  const fetch = fakeFetch(() =>
    ok({
      content: [
        {
          inquiryId: 3,
          content: '문의',
          orderId: 2000012345,
          itemName: '상품 A',
          csPartnerCounselingStatus: 'NONE',
          vendorItemId: 5,
          answeredAt: '2026-01-02 10:00:00',
          buyerPhone: '010-1234-5678',
          buyerEmail: 'a@b.c',
          replies: [
            {
              answerId: 1,
              content: '답변',
              replyAt: '2026-01-02 11:00:00',
              replyBy: '이름',
            },
          ],
        },
      ],
    }),
  );
  const result = await call(
    'coupang.list_call_center_inquiries',
    {
      start_date: '2026-01-01',
      end_date: '2026-01-02',
      partner_counseling_status: 'NO_ANSWER',
      page_size: 5,
      page_num: 2,
    },
    fetch,
  );
  assert.equal(
    fetch.calls[0].url,
    `${BASE}${ORDERS}/callCenterInquiries?vendorId=A00012345&inquiryStartAt=2026-01-01&inquiryEndAt=2026-01-02&partnerCounselingStatus=NO_ANSWER&pageSize=5&pageNum=2`,
  );
  assert.deepEqual(result.data.items, [
    {
      inquiryId: 3,
      csPartnerCounselingStatus: 'NONE',
      vendorItemId: 5,
      answeredAt: '2026-01-02 10:00:00',
      itemName: '상품 A',
      content: '문의',
      orderId: 2000012345,
      answers: [
        { answerId: 1, content: '답변', replyAt: '2026-01-02 11:00:00' },
      ],
    },
  ]);
});

test('the query string that is signed is the one that is sent', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 5) });
  const fetch = fakeFetch(() => ok([]));
  await call(
    'coupang.list_products',
    { seller_product_name: '~ a+b/c?', next_token: 'tok=/+' },
    fetch,
  );
  const { url, headers } = fetch.calls[0];
  const [path, query] = url.slice(BASE.length).split('?');
  const expected = createHmac('sha256', 'secret-key-1')
    .update(`260105T000000ZGET${path}${query}`)
    .digest('hex');
  assert.ok(headers.authorization.endsWith(`signature=${expected}`));
});

test('invalid input is refused by parse', () => {
  const bad = [
    ['coupang.list_orders', {}],
    [
      'coupang.list_orders',
      {
        created_from: '2026-01-01',
        created_to: '2026-02-05',
        status: 'ACCEPT',
      },
    ],
    [
      'coupang.list_orders',
      {
        created_from: '2026-01-05',
        created_to: '2026-01-01',
        status: 'ACCEPT',
      },
    ],
    [
      'coupang.list_orders',
      { created_from: '2026-01-01', created_to: '2026-01-02', status: 'NOPE' },
    ],
    [
      'coupang.list_orders',
      {
        created_from: '2026-01-01',
        created_to: '2026-01-02',
        status: 'ACCEPT',
        max_per_page: 51,
      },
    ],
    [
      'coupang.list_orders',
      {
        created_from: '2026-01-01',
        created_to: '2026-01-02',
        status: 'ACCEPT',
        vendor_id: 'A1',
      },
    ],
    ['coupang.get_order', { shipment_box_id: '12/../x' }],
    ['coupang.get_order', { shipment_box_id: 5 }],
    ['coupang.list_products', { max_per_page: 101 }],
    ['coupang.list_products', { seller_product_name: '\ud800' }],
    ['coupang.list_products', { seller_product_name: 'x'.repeat(21) }],
    ['coupang.list_products', { status: 'x' }],
    ['coupang.list_products', { next_token: 'a&b' }],
    [
      'coupang.list_inquiries',
      { start_date: '2026-01-01', end_date: '2026-01-09' },
    ],
    [
      'coupang.list_inquiries',
      { start_date: '2026-01-01', end_date: '2026-01-02', page_size: 51 },
    ],
    [
      'coupang.list_inquiries',
      { start_date: '2026-02-30', end_date: '2026-03-01' },
    ],
    [
      'coupang.list_call_center_inquiries',
      { start_date: '2026-01-01', end_date: '2026-01-02', page_size: 31 },
    ],
    [
      'coupang.list_call_center_inquiries',
      {
        start_date: '2026-01-01',
        end_date: '2026-01-02',
        partner_counseling_status: 'ALL',
      },
    ],
  ];
  for (const [id, input] of bad)
    assert.equal(
      tools[id].parse(input),
      null,
      `${id} ${JSON.stringify(input)}`,
    );
  assert.equal(tools['coupang.get_order'].parse(null), null);
});

test('missing credentials and a malformed vendor ID or access key make no request', async () => {
  const fetch = fakeFetch(() => ok([]));
  for (const missing of ['accessKey', 'secretKey', 'vendorId']) {
    const result = await call('coupang.list_products', {}, fetch, {
      ...secrets,
      [missing]: '',
    });
    assert.deepEqual(result, {
      status: 503,
      error: 'provider_not_configured',
      providerAttempts: 0,
    });
  }
  for (const bad of [
    { vendorId: 'A1/../x' },
    { accessKey: 'ak\n' },
    { accessKey: '키' },
  ]) {
    const result = await call('coupang.list_products', {}, fetch, {
      ...secrets,
      ...bad,
    });
    assert.equal(result.error, 'provider_key_invalid');
    assert.equal(result.providerAttempts, 0);
  }
  assert.equal(fetch.calls.length, 0);
});

test('provider failures map to stable codes without the provider message', async () => {
  const secretText = 'Hmac key is expired SECRET-MESSAGE';
  const cases = [
    [json({ message: secretText }, 401), 403, 'provider_key_invalid'],
    [json({ message: secretText }, 403), 403, 'provider_ip_blocked'],
    [json({ message: secretText }, 429), 429, 'provider_rate_limited'],
    [json({ message: secretText }, 500), 502, 'provider_error'],
    [json({ message: secretText }, 404), 502, 'provider_error'],
    [
      json({ code: 'ERROR', message: secretText, data: null }),
      502,
      'provider_error',
    ],
    [new Response('<html>not json', { status: 200 }), 502, 'provider_error'],
    [json({ code: 200, data: 'nope' }), 502, 'provider_error'],
    [json({ code: 200, data: { foo: 1 } }), 502, 'provider_error'],
    [json({ code: 200, data: ['x', null] }), 502, 'provider_error'],
    [new Error('network down'), 502, 'provider_unavailable'],
    [
      new DOMException('timed out', 'TimeoutError'),
      502,
      'provider_unavailable',
    ],
  ];
  for (const [answer, status, error] of cases) {
    const fetch = fakeFetch(() => answer);
    const result = await call('coupang.list_products', {}, fetch);
    assert.equal(result.status, status, error);
    assert.equal(result.error, error);
    assert.ok(!JSON.stringify(result).includes('SECRET-MESSAGE'));
  }
});

test('the request has a timeout and refuses redirects', async () => {
  let init;
  const fetch = async (_url, options) => {
    init = options;
    return json(ok([]));
  };
  await call('coupang.list_products', {}, fetch);
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
});

test('characters encodeURIComponent leaves are encoded, and the signature covers the sent URL', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 5) });
  const fetch = fakeFetch(() => ok([]));
  await call('coupang.list_products', { seller_product_name: "a'!()*" }, fetch);
  const { url, headers } = fetch.calls[0];
  assert.match(url, /sellerProductName=a%27%21%28%29%2A$/);
  assert.equal(new URL(url).search.slice(1), url.split('?')[1]);
  const [path, query] = url.slice(BASE.length).split('?');
  const expected = createHmac('sha256', 'secret-key-1')
    .update(`260105T000000ZGET${path}${query}`)
    .digest('hex');
  assert.ok(headers.authorization.endsWith(`signature=${expected}`));
});

test('call center inquiries default to partner_counseling_status NONE', () => {
  const parsed = tools['coupang.list_call_center_inquiries'].parse({
    start_date: '2026-01-01',
    end_date: '2026-01-02',
  });
  assert.equal(parsed.partner_counseling_status, 'NONE');
});

test('every request carries X-Requested-By with the vendor ID', async () => {
  const fetch = fakeFetch(() => ok([]));
  await call('coupang.list_products', {}, fetch);
  assert.equal(fetch.calls[0].headers['x-requested-by'], 'A00012345');
});
