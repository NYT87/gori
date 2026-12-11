import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCafe24Input, runCafe24 } from '../src/cafe24/api.js';
import { tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const run = (id, input, fetcher, ...account) =>
  runCafe24(
    id,
    input,
    'cf-token',
    fetcher,
    ...(account.length ? account : ['myshop']),
  );
const ORDERS = {
  start_date: '2026-12-01',
  end_date: '2026-12-10',
};

test('parse accepts valid input and rejects the rest', () => {
  assert.deepEqual(parseCafe24Input('cafe24.list_orders', ORDERS), {
    input: { ...ORDERS, limit: 20, offset: 0 },
  });
  const bad = [
    ['cafe24.list_orders', {}],
    ['cafe24.list_orders', { ...ORDERS, end_date: '2026-11-01' }],
    ['cafe24.list_orders', { ...ORDERS, end_date: '2027-06-01' }],
    ['cafe24.list_orders', { ...ORDERS, order_status: ['x'] }],
    ['cafe24.list_orders', { ...ORDERS, order_status: [] }],
    ['cafe24.list_orders', { ...ORDERS, limit: 101 }],
    ['cafe24.list_orders', { ...ORDERS, connection: 'a' }],
    ['cafe24.get_order', { order_id: '../x' }],
    ['cafe24.get_order', {}],
    ['cafe24.list_products', { display: 'T' }],
    ['cafe24.list_products', { category: 0 }],
    ['cafe24.get_product', { product_no: '1' }],
    ['cafe24.nope', {}],
    ['cafe24.get_product', null],
  ];
  for (const [id, input] of bad)
    assert.equal(
      parseCafe24Input(id, input),
      null,
      `${id} ${JSON.stringify(input)}`,
    );
});

test('list_orders calls the shop host with the token and drops personal data', async () => {
  const fetcher = scriptedFetcher(() =>
    jsonResponse({
      orders: [
        {
          order_id: '20261201-0000001',
          order_date: '2026-12-01T10:00:00+09:00',
          paid: 'T',
          canceled: 'F',
          payment_amount: '12000.00',
          billing_name: '홍길동',
          buyer_email: 'a@b.c',
          receivers: [
            { name: '홍길동', cellphone: '010-1111-2222', address1: 'x' },
          ],
        },
      ],
    }),
  );
  const result = await run(
    'cafe24.list_orders',
    { ...ORDERS, order_status: ['N10', 'N20'], limit: 5, offset: 0 },
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://myshop.cafe24api.com/api/v2/admin/orders',
  );
  assert.equal(url.searchParams.get('order_status'), 'N10,N20');
  assert.equal(url.searchParams.get('limit'), '5');
  assert.equal(fetcher.calls[0].init.headers.Authorization, 'Bearer cf-token');
  assert.equal(fetcher.calls[0].init.redirect, 'error');
  assert.equal(result.status, 200);
  assert.equal(result.data.orders[0].order_id, '20261201-0000001');
  assert.equal(result.data.orders[0].payment_amount, '12000.00');
  const text = JSON.stringify(result);
  for (const secret of ['홍길동', '010-1111', 'a@b.c', 'address'])
    assert.ok(!text.includes(secret), secret);
  const tool = tools.find((entry) => entry.id === 'cafe24.list_orders');
  assertMatchesSchema(tool.outputSchema, result.data);
});

test('get_order embeds items and keeps only item fields', async () => {
  const fetcher = scriptedFetcher(() =>
    jsonResponse({
      order: {
        order_id: 'A1',
        buyer_cellphone: '010-0',
        items: [
          {
            product_no: 7,
            product_name: 'Mug',
            quantity: 2,
            receiver_name: 'x',
          },
        ],
      },
    }),
  );
  const result = await run('cafe24.get_order', { order_id: 'A1' }, fetcher);
  const url = new URL(fetcher.calls[0].url);
  assert.equal(url.pathname, '/api/v2/admin/orders/A1');
  assert.equal(url.searchParams.get('embed'), 'items');
  assert.equal(result.data.items[0].product_no, '7');
  assert.equal(result.data.items[0].quantity, '2');
  assert.ok(!JSON.stringify(result).includes('010-0'));
  assert.ok(!JSON.stringify(result).includes('receiver'));
});

test('list_products maps filters and get_product returns variant stock', async () => {
  const list = scriptedFetcher(() =>
    jsonResponse({
      products: [
        { product_no: 1, product_name: 'Mug', price: '9000.00', display: 'T' },
      ],
    }),
  );
  const listed = await run(
    'cafe24.list_products',
    {
      keyword: 'mug',
      category: 3,
      display: true,
      selling: false,
      limit: 20,
      offset: 0,
    },
    list,
  );
  const url = new URL(list.calls[0].url);
  assert.equal(url.searchParams.get('product_name'), 'mug');
  assert.equal(url.searchParams.get('display'), 'T');
  assert.equal(url.searchParams.get('selling'), 'F');
  assert.equal(listed.data.products[0].product_no, '1');
  const one = scriptedFetcher(() =>
    jsonResponse({
      product: {
        product_no: 1,
        product_name: 'Mug',
        variants: [{ variant_code: 'P1', quantity: 4 }],
      },
    }),
  );
  const got = await run('cafe24.get_product', { product_no: 1 }, one);
  assert.equal(new URL(one.calls[0].url).pathname, '/api/v2/admin/products/1');
  assert.equal(got.data.variants[0].quantity, '4');
  assert.equal(got.data.product_no, 1);
  for (const [id, data] of [
    ['cafe24.get_product', got.data],
    ['cafe24.list_products', listed.data],
  ])
    assertMatchesSchema(
      tools.find((entry) => entry.id === id).outputSchema,
      data,
    );
});

test('failures become stable codes and no provider body is forwarded', async () => {
  const secret = 'SECRET-PROVIDER-TEXT';
  const cases = [
    [429, 'provider_rate_limited', 429],
    [401, 'connection_expired', 409],
    [403, 'connection_scope_missing', 409],
    [404, 'not_found', 404],
    [422, 'not_found', 404],
    [500, 'provider_error', 502],
  ];
  for (const [status, error, mapped] of cases) {
    const fetcher = scriptedFetcher(
      () =>
        new Response(JSON.stringify({ error: { message: secret } }), {
          status,
          headers: { 'X-Api-Call-Limit': '40/40' },
        }),
    );
    const result = await run('cafe24.get_order', { order_id: 'A1' }, fetcher);
    assert.deepEqual(result, { status: mapped, error, providerAttempts: 1 });
    assert.ok(!JSON.stringify(result).includes(secret));
    assert.equal(fetcher.calls.length, 1, 'no retry');
  }
  const down = await run(
    'cafe24.list_products',
    { limit: 20, offset: 0 },
    scriptedFetcher(() => new Error('boom')),
  );
  assert.equal(down.error, 'provider_unavailable');
  const html = await run(
    'cafe24.list_products',
    { limit: 20, offset: 0 },
    scriptedFetcher(() => new Response('<html>', { status: 200 })),
  );
  assert.equal(html.error, 'provider_error');
});

test('a missing or odd account never reaches the network', async () => {
  for (const account of [undefined, '', 'a.evil.com', 'x/y', 'A B']) {
    const fetcher = scriptedFetcher(() => jsonResponse({}));
    const result = await run(
      'cafe24.list_products',
      { limit: 20, offset: 0 },
      fetcher,
      account,
    );
    assert.equal(result.error, 'connection_expired');
    assert.equal(fetcher.calls.length, 0);
  }
});

test('list_orders refuses impossible calendar dates', () => {
  for (const [start_date, end_date] of [
    ['2026-02-31', '2026-03-05'],
    ['2026-03-01', '2026-02-30'],
    ['2026-13-01', '2026-13-02'],
  ])
    assert.equal(
      parseCafe24Input('cafe24.list_orders', { start_date, end_date }),
      null,
    );
});
