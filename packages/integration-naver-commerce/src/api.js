import bcrypt from 'bcryptjs';

// Read-only Naver Commerce (SmartStore) calls on the seller's own 내스토어 application. Naver's bodies and messages are never
// forwarded: failures become stable error codes. Paths and fields follow apicenter.commerce.naver.com (docs 2.92.0).
const BASE = 'https://api.commerce.naver.com/external';
const TIMEOUT_MS = 15000;
const DAY_MS = 24 * 3600e3;
const fail = (status, error, providerAttempts = 1) => ({
  status,
  error,
  providerAttempts,
});
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
const isInt = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;
// An ISO 8601 date-time with an offset, so the instant is unambiguous.
const instant = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value)
    : NaN;
// Naver's date-time format: yyyy-MM-dd'T'HH:mm:ss.SSSXXX, here always in Korea time.
const kst = (ms) =>
  new Date(ms + 9 * 3600e3).toISOString().replace('Z', '+09:00');

export const ORDER_STATUSES = [
  'PAYMENT_WAITING',
  'PAYED',
  'DELIVERING',
  'DELIVERED',
  'PURCHASE_DECIDED',
  'EXCHANGED',
  'CANCELED',
  'RETURNED',
  'CANCELED_BY_NOPAYMENT',
];
const FIELDS = {
  'naver_commerce.list_orders': [
    'from',
    'to',
    'statuses',
    'page',
    'page_size',
    'include_recipient',
  ],
  'naver_commerce.get_product_orders': [
    'product_order_ids',
    'include_recipient',
  ],
  'naver_commerce.list_customer_inquiries': [
    'start_date',
    'end_date',
    'answered',
    'page',
    'page_size',
    'include_recipient',
  ],
  'naver_commerce.list_product_qnas': [
    'start_date',
    'end_date',
    'answered',
    'page',
    'page_size',
  ],
};

// Validates a tool call's input and fills its defaults. Returns the input, or null when invalid.
export function parseInput(toolId, input) {
  if (!Object.hasOwn(FIELDS, toolId) || !isObject(input)) return null;
  if (Object.keys(input).some((key) => !FIELDS[toolId].includes(key)))
    return null;
  const { include_recipient = false, answered, page = 1 } = input;
  if (typeof include_recipient !== 'boolean' || !isInt(page, 1, 100000))
    return null;
  const base = { include_recipient, page };
  if (toolId === 'naver_commerce.get_product_orders') {
    const ids = input.product_order_ids;
    return Array.isArray(ids) &&
      ids.length >= 1 &&
      ids.length <= 300 &&
      ids.every((id) => typeof id === 'string' && /^\d{1,30}$/.test(id))
      ? { product_order_ids: ids, include_recipient }
      : null;
  }
  if (toolId === 'naver_commerce.list_orders') {
    const { page_size = 100, statuses = [] } = input;
    const from = instant(input.from);
    const to = input.to === undefined ? from + DAY_MS : instant(input.to);
    return Number.isFinite(from) &&
      Number.isFinite(to) &&
      to > from &&
      to - from <= DAY_MS &&
      isInt(page_size, 1, 300) &&
      Array.isArray(statuses) &&
      statuses.every((status) => ORDER_STATUSES.includes(status))
      ? { ...base, from: kst(from), to: kst(to), page_size, statuses }
      : null;
  }
  const { start_date, end_date, page_size = 20 } = input;
  const range =
    isDate(start_date) && isDate(end_date) && start_date <= end_date;
  if (!range || (answered !== undefined && typeof answered !== 'boolean'))
    return null;
  const common = {
    ...base,
    start_date,
    end_date,
    ...(answered === undefined ? {} : { answered }),
  };
  if (toolId === 'naver_commerce.list_customer_inquiries')
    return isInt(page_size, 10, 200) ? { ...common, page_size } : null;
  return isInt(page_size, 1, 100) ? { ...common, page_size } : null;
}

const pick = (source, keys) => {
  const out = {};
  if (isObject(source))
    for (const key of keys)
      if (source[key] !== undefined) out[key] = source[key];
  return out;
};
// Personal data: only with include_recipient. Never returned at all: customs codes, one-time certification numbers, door entry
// codes (entryMethodContent), coordinates, orderer id and number.
const RECIPIENT = [
  'name',
  'tel1',
  'tel2',
  'baseAddress',
  'detailedAddress',
  'zipCode',
];
const ORDER = [
  'orderId',
  'orderDate',
  'paymentDate',
  'paymentMeans',
  'payLocationType',
];
const PRODUCT_ORDER = [
  'productOrderId',
  'productOrderStatus',
  'claimType',
  'claimStatus',
  'placeOrderStatus',
  'productId',
  'productName',
  'productOption',
  'optionCode',
  'quantity',
  'unitPrice',
  'totalProductAmount',
  'totalPaymentAmount',
  'shippingDueDate',
  'decisionDate',
];
const DELIVERY = [
  'deliveryStatus',
  'deliveryMethod',
  'deliveryCompany',
  'trackingNumber',
  'sendDate',
  'deliveredDate',
];
function shapeOrder(entry, includeRecipient) {
  const detail = isObject(entry?.content) ? entry.content : entry;
  const productOrder = detail?.productOrder;
  return {
    order: {
      ...pick(detail?.order, ORDER),
      ...(includeRecipient
        ? {
            ordererName: detail?.order?.ordererName,
            ordererTel: detail?.order?.ordererTel,
          }
        : {}),
    },
    productOrder: {
      ...pick(productOrder, PRODUCT_ORDER),
      ...(includeRecipient
        ? { shippingAddress: pick(productOrder?.shippingAddress, RECIPIENT) }
        : {}),
    },
    delivery: pick(detail?.delivery, DELIVERY),
  };
}
const INQUIRY = [
  'inquiryNo',
  'category',
  'title',
  'inquiryContent',
  'inquiryRegistrationDateTime',
  'answered',
  'answerContent',
  'answerRegistrationDateTime',
  'orderId',
  'productNo',
  'productName',
  'productOrderIdList',
];
const QNA = [
  'questionId',
  'productId',
  'productName',
  'question',
  'answer',
  'answered',
  'createDate',
  'maskedWriterId',
];
const PAGING = ['page', 'size', 'totalElements', 'totalPages', 'hasNext'];
const rows = (body) => {
  for (const candidate of [
    body?.data?.contents,
    body?.contents,
    body?.content,
    body?.data,
  ])
    if (Array.isArray(candidate)) return candidate;
  return null;
};
const paging = (body) => ({
  ...pick(body, PAGING),
  ...pick(body?.data?.pagination ?? body?.pagination, PAGING),
});
const startOf = (date) => `${date}T00:00:00.000+09:00`;
const endOf = (date) => `${date}T23:59:59.999+09:00`;

// Each tool's request and how its body is shaped. `shape` returns null for a body that is not what Naver documents.
const TOOLS = {
  'naver_commerce.list_orders': {
    method: 'GET',
    path: '/v1/pay-order/seller/product-orders',
    query: ({ from, to, statuses, page, page_size }) => ({
      from,
      to,
      page,
      pageSize: page_size,
      ...(statuses.length ? { productOrderStatuses: statuses.join(',') } : {}),
    }),
    shape: (body, input) => {
      const list = rows(body);
      return (
        list && {
          items: list.map((entry) =>
            shapeOrder(entry, input.include_recipient),
          ),
          pagination: paging(body),
        }
      );
    },
  },
  'naver_commerce.get_product_orders': {
    method: 'POST',
    path: '/v1/pay-order/seller/product-orders/query',
    body: ({ product_order_ids }) => ({ productOrderIds: product_order_ids }),
    shape: (body, input) => {
      const list = rows(body);
      return (
        list && {
          items: list.map((entry) =>
            shapeOrder(entry, input.include_recipient),
          ),
        }
      );
    },
  },
  'naver_commerce.list_customer_inquiries': {
    method: 'GET',
    path: '/v1/pay-user/inquiries',
    query: ({ start_date, end_date, answered, page, page_size }) => ({
      startSearchDate: start_date,
      endSearchDate: end_date,
      page,
      size: page_size,
      ...(answered === undefined ? {} : { answered }),
    }),
    shape: (body, input) => {
      const list = rows(body);
      return (
        list && {
          items: list.map((item) => ({
            ...pick(item, INQUIRY),
            ...(input.include_recipient ? pick(item, ['customerName']) : {}),
          })),
          pagination: paging(body),
        }
      );
    },
  },
  'naver_commerce.list_product_qnas': {
    method: 'GET',
    path: '/v1/contents/qnas',
    query: ({ start_date, end_date, answered, page, page_size }) => ({
      fromDate: startOf(start_date),
      toDate: endOf(end_date),
      page,
      size: page_size,
      ...(answered === undefined ? {} : { answered }),
    }),
    shape: (body) => {
      const list = rows(body);
      return (
        list && {
          items: list.map((item) => pick(item, QNA)),
          pagination: paging(body),
        }
      );
    },
  },
};

const SALT = /^\$2[aby]\$(0[4-9]|1[0-2])\$[./A-Za-z0-9]{22}/;

// The code of Naver's error body (GW.AUTHN, GW.IP_NOT_ALLOWED, ...), or ''.
const codeOf = (body) => (typeof body?.code === 'string' ? body.code : '');
// How a refused call maps to our stable codes; the token endpoint refusing the credentials is the key, an API refusing the
// token after the app signed in is the missing API group.
function refusal(status, code, atToken) {
  if (code === 'GW.IP_NOT_ALLOWED') return fail(403, 'provider_ip_blocked');
  if (status === 429 || code === 'GW.RATE_LIMIT' || code === 'GW.QUOTA_LIMIT')
    return fail(429, 'provider_rate_limited');
  if (atToken && [400, 401, 403].includes(status))
    return fail(403, 'provider_key_invalid');
  if (status === 403) return fail(403, 'provider_key_not_approved');
  return fail(502, 'provider_error');
}

const signal = (outer) =>
  outer
    ? AbortSignal.any([outer, AbortSignal.timeout(TIMEOUT_MS)])
    : AbortSignal.timeout(TIMEOUT_MS);

// `signal` is the token cache's: it ends the request when the cache gives up on this issue.
async function issueToken(secrets, fetcher, abort) {
  const { applicationId, applicationSecret } = secrets;
  // A few seconds in the past: Naver refuses a timestamp ahead of its own clock.
  const timestamp = Date.now() - 3000;
  // The secret is the bcrypt salt, and its cost runs on the main thread: refuse costs above 12 (Naver's are 10) so a bad
  // secret cannot block the server.
  if (!SALT.test(applicationSecret ?? ''))
    throw fail(403, 'provider_key_invalid', 0);
  let sign;
  try {
    sign = btoa(
      bcrypt.hashSync(`${applicationId}_${timestamp}`, applicationSecret),
    );
  } catch {
    // The secret is the bcrypt salt, so a malformed one cannot sign.
    throw fail(403, 'provider_key_invalid', 0);
  }
  let response;
  let body;
  try {
    response = await fetcher(`${BASE}/v1/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: applicationId,
        timestamp: String(timestamp),
        client_secret_sign: sign,
        grant_type: 'client_credentials',
        type: 'SELF',
      }).toString(),
      redirect: 'error',
      signal: signal(abort),
    });
    body = await response.json().catch(() => null);
  } catch {
    throw fail(502, 'provider_unavailable');
  }
  if (!response.ok) throw refusal(response.status, codeOf(body), true);
  if (typeof body?.access_token !== 'string') throw fail(502, 'provider_error');
  const seconds = Number.isFinite(body.expires_in) ? body.expires_in : 10800;
  return {
    token: body.access_token,
    expires: Date.now() + (seconds - 60) * 1000,
  };
}

const tokenFor = (secrets, fetcher, tokens) =>
  tokens
    ? tokens.issue((options) => issueToken(secrets, fetcher, options?.signal))
    : issueToken(secrets, fetcher).then((issued) => issued.token);

async function call(tool, input, secrets, fetcher, tokens, retried) {
  let token;
  try {
    token = await tokenFor(secrets, fetcher, tokens);
  } catch (error) {
    // Only an outcome (a plain object: ours, or the token cache's) is a result; an Error, such as a storage failure, propagates.
    if (error instanceof Error) throw error;
    return error;
  }
  const url = new URL(BASE + tool.path);
  if (tool.query)
    for (const [name, value] of Object.entries(tool.query(input)))
      url.searchParams.set(name, String(value));
  let response;
  let body;
  try {
    response = await fetcher(url, {
      method: tool.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(tool.body ? { 'content-type': 'application/json' } : {}),
      },
      ...(tool.body ? { body: JSON.stringify(tool.body(input)) } : {}),
      redirect: 'error',
      signal: signal(),
    });
    body = await response.json().catch(() => null);
  } catch {
    return fail(502, 'provider_unavailable');
  }
  if (!retried && response.status === 401 && codeOf(body) === 'GW.AUTHN') {
    // Forget the refused token (a newer one another caller stored stays) and retry once with a fresh one.
    await tokens?.drop(token);
    return call(tool, input, secrets, fetcher, tokens, true);
  }
  // A fresh token refused again: the application lacks this API's group (Naver FAQ 1013).
  if (response.status === 401 && codeOf(body) === 'GW.AUTHN')
    return fail(403, 'provider_key_not_approved');
  if (!response.ok) return refusal(response.status, codeOf(body), false);
  const data = tool.shape(body, input);
  return data
    ? { status: 200, data, providerAttempts: 1 }
    : fail(502, 'provider_error');
}

// `input` comes from parseInput.
export async function run(toolId, input, secrets, fetcher = fetch, tokens) {
  const { applicationId, applicationSecret } = secrets ?? {};
  if (!applicationId || !applicationSecret)
    return fail(503, 'provider_not_configured', 0);
  // Counts the requests this call makes itself (a token issue, the call, a retry); a token shared from another call is not its own.
  let providerAttempts = 0;
  const counted = (...args) => {
    providerAttempts += 1;
    return fetcher(...args);
  };
  const result = await call(TOOLS[toolId], input, secrets, counted, tokens);
  return { ...result, providerAttempts };
}
