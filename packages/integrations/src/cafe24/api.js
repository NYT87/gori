// Cafe24 Admin API reads (#72). The token comes from a resolved connection and `account` is its mall id; nothing here stores or logs
// either. Cafe24 bodies are never forwarded: failures become stable codes, and buyer names, phones, emails and addresses are never copied.
//
// Confirmed against Cafe24's docs: hosts and the /api/v2/admin prefix, Bearer auth, scopes READ_ORDER/READ_PRODUCT (mall.read_order,
// mall.read_product), GET /orders and GET /products with limit and offset, `X-Api-Call-Limit: used/capacity` on every answer, a leaky
// bucket of 40 draining 2 per second, 429 when full, and an error body of { error: { code, message } }.
// shortcut: everything below about parameter names and maxima (start_date, end_date, order_status, embed, product_name, category,
// display, selling, the 90-day span, offset caps) and about response field names was not readable in the docs; it follows Cafe24's
// published Admin API as remembered. Check each against a real shop before relying on it.
export const MALL_ID = /^[a-z0-9]{2,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = /^[NCRE]\d{2}$/;
const MAX_SPAN_MS = 90 * 86400000;

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const extra = (rest) => Object.keys(rest).length > 0;
const day = (value) =>
  typeof value === 'string' && DATE.test(value) ? Date.parse(value) : NaN;
const paging = (limit = 20, offset = 0) =>
  Number.isInteger(limit) &&
  limit >= 1 &&
  limit <= 100 &&
  Number.isInteger(offset) &&
  offset >= 0 &&
  offset <= 8000
    ? { limit, offset }
    : null;
const text = (value, max) =>
  typeof value === 'string' && value.length >= 1 && value.length <= max;

const PARSERS = {
  'cafe24.list_orders': ({
    start_date,
    end_date,
    order_status,
    limit,
    offset,
    ...rest
  }) => {
    const start = day(start_date);
    const end = day(end_date);
    const page = paging(limit, offset);
    if (
      extra(rest) ||
      !page ||
      !(end >= start) ||
      end - start > MAX_SPAN_MS ||
      (order_status !== undefined &&
        (!Array.isArray(order_status) ||
          order_status.length < 1 ||
          order_status.length > 10 ||
          !order_status.every(
            (code) => typeof code === 'string' && STATUS.test(code),
          )))
    )
      return null;
    return {
      start_date,
      end_date,
      ...(order_status === undefined ? {} : { order_status }),
      ...page,
    };
  },
  'cafe24.get_order': ({ order_id, ...rest }) =>
    extra(rest) || !text(order_id, 40) || !/^[\w-]+$/.test(order_id)
      ? null
      : { order_id },
  'cafe24.list_products': ({
    keyword,
    category,
    display,
    selling,
    limit,
    offset,
    ...rest
  }) => {
    const page = paging(limit, offset);
    if (
      extra(rest) ||
      !page ||
      (keyword !== undefined && !text(keyword, 100)) ||
      (category !== undefined &&
        !(Number.isInteger(category) && category > 0)) ||
      (display !== undefined && typeof display !== 'boolean') ||
      (selling !== undefined && typeof selling !== 'boolean')
    )
      return null;
    return {
      ...(keyword === undefined ? {} : { keyword }),
      ...(category === undefined ? {} : { category }),
      ...(display === undefined ? {} : { display }),
      ...(selling === undefined ? {} : { selling }),
      ...page,
    };
  },
  'cafe24.get_product': ({ product_no, ...rest }) =>
    extra(rest) || !Number.isInteger(product_no) || product_no < 1
      ? null
      : { product_no },
};

// Validates a Cafe24 tool call's input. Returns { input } or null when invalid (core splits off `connection` first).
export function parseCafe24Input(toolId, input) {
  if (!isObject(input) || !Object.hasOwn(PARSERS, toolId)) return null;
  const parsed = PARSERS[toolId](input);
  return parsed ? { input: parsed } : null;
}

const fail = (status, error) => ({ status, error, providerAttempts: 1 });
// `missing`: the statuses that mean the one thing asked for does not exist (get tools).
async function call(account, path, params, token, fetcher, missing = []) {
  // The mall id becomes a hostname: refuse anything but a plain mall id even though core checked it.
  if (typeof account !== 'string' || !MALL_ID.test(account))
    return { failure: fail(409, 'connection_expired') };
  const url = new URL(`https://${account}.cafe24api.com/api/v2/admin${path}`);
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, String(value));
  let response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { failure: fail(502, 'provider_unavailable') };
  }
  let body = null;
  try {
    body = JSON.parse(await response.text());
  } catch {
    /* not JSON */
  }
  // 429 is the leaky bucket (X-Api-Call-Limit full): no retry here, the caller backs off.
  if (response.status === 429)
    return { failure: fail(429, 'provider_rate_limited') };
  if (response.status === 401)
    return { failure: fail(409, 'connection_expired') };
  if (response.status === 403)
    return { failure: fail(409, 'connection_scope_missing') };
  if (missing.includes(response.status))
    return { failure: fail(404, 'not_found') };
  if (!response.ok || !isObject(body))
    return { failure: fail(502, 'provider_error') };
  return { body };
}

const rows = (value) => (Array.isArray(value) ? value.filter(isObject) : []);
const ok = (data) => ({ status: 200, providerAttempts: 1, data });
// Cafe24 sends amounts and quantities as strings or numbers; both are kept as text so nothing is rounded.
const scalar = (value) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : null;
const pick = (source, names) =>
  Object.fromEntries(names.map((name) => [name, scalar(source[name])]));

// Only these fields leave: no buyer or receiver name, phone, email, address or memo.
const ORDER = [
  'order_id',
  'order_date',
  'payment_date',
  'paid',
  'canceled',
  'payment_amount',
  'currency',
  'payment_method_name',
];
const ITEM = [
  'order_item_code',
  'product_no',
  'product_code',
  'product_name',
  'option_value',
  'quantity',
  'product_price',
  'order_status',
  'shipping_company_name',
  'tracking_no',
];
const PRODUCT = [
  'product_no',
  'product_code',
  'product_name',
  'price',
  'display',
  'selling',
  'created_date',
];
const VARIANT = ['variant_code', 'option', 'quantity', 'display', 'selling'];

const RUNNERS = {
  async 'cafe24.list_orders'(input, token, fetcher, account) {
    const { body, failure } = await call(
      account,
      '/orders',
      {
        start_date: input.start_date,
        end_date: input.end_date,
        ...(input.order_status
          ? { order_status: input.order_status.join(',') }
          : {}),
        limit: input.limit,
        offset: input.offset,
      },
      token,
      fetcher,
    );
    return (
      failure ?? ok({ orders: rows(body.orders).map((o) => pick(o, ORDER)) })
    );
  },
  async 'cafe24.get_order'(input, token, fetcher, account) {
    const { body, failure } = await call(
      account,
      '/orders/' + encodeURIComponent(input.order_id),
      { embed: 'items' },
      token,
      fetcher,
      // shortcut: Cafe24's status for an unknown order id is unconfirmed; 404 and 422 are both taken as not found.
      [404, 422],
    );
    if (failure) return failure;
    const order = isObject(body.order) ? body.order : null;
    return order
      ? ok({
          ...pick(order, ORDER),
          order_id: input.order_id, // never null, as the output schema says
          items: rows(order.items).map((item) => pick(item, ITEM)),
        })
      : fail(502, 'provider_error');
  },
  async 'cafe24.list_products'(input, token, fetcher, account) {
    const { body, failure } = await call(
      account,
      '/products',
      {
        ...(input.keyword ? { product_name: input.keyword } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.display === undefined
          ? {}
          : { display: input.display ? 'T' : 'F' }),
        ...(input.selling === undefined
          ? {}
          : { selling: input.selling ? 'T' : 'F' }),
        limit: input.limit,
        offset: input.offset,
      },
      token,
      fetcher,
    );
    return (
      failure ??
      ok({ products: rows(body.products).map((p) => pick(p, PRODUCT)) })
    );
  },
  async 'cafe24.get_product'(input, token, fetcher, account) {
    const { body, failure } = await call(
      account,
      `/products/${input.product_no}`,
      { embed: 'variants' },
      token,
      fetcher,
      [404, 422],
    );
    if (failure) return failure;
    const product = isObject(body.product) ? body.product : null;
    return product
      ? ok({
          ...pick(product, PRODUCT),
          product_no: input.product_no, // an integer, as the output schema says
          variants: rows(product.variants).map((v) => pick(v, VARIANT)),
        })
      : fail(502, 'provider_error');
  },
};

// `input` is already validated by parseCafe24Input. Result: { status, data | error, providerAttempts }.
export function runCafe24(toolId, input, token, fetcher = fetch, account) {
  return RUNNERS[toolId](input, token, fetcher, account);
}
