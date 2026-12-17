// Read-only Coupang (Wing) calls with the seller's own Open API key. Coupang's bodies and messages are never forwarded:
// failures become stable error codes. Paths and parameters follow developers.coupang.com (read through search extracts).
const BASE = 'https://api-gateway.coupang.com';
const ORDERS = '/v2/providers/openapi/apis/api/v5/vendors';
const PRODUCTS =
  '/v2/providers/seller_api/apis/api/v1/marketplace/seller-products';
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
// The vendor ID (업체코드) is a path segment: refuse anything that is not an id.
const VENDOR_ID = /^[A-Z0-9]{1,20}$/;

export const ORDER_STATUSES = [
  'ACCEPT',
  'INSTRUCT',
  'DEPARTURE',
  'DELIVERING',
  'FINAL_DELIVERY',
  'NONE_TRACKING',
];
export const PRODUCT_STATUSES = [
  'IN_REVIEW',
  'SAVED',
  'APPROVING',
  'APPROVED',
  'PARTIAL_APPROVED',
  'DENIED',
  'DELETED',
];
export const ANSWERED_TYPES = ['ALL', 'ANSWERED', 'NOANSWER'];
export const COUNSELING_STATUSES = ['NONE', 'ANSWER', 'NO_ANSWER', 'TRANSFER'];

const FIELDS = {
  'coupang.list_orders': [
    'created_from',
    'created_to',
    'status',
    'max_per_page',
    'next_token',
  ],
  'coupang.get_order': ['shipment_box_id'],
  'coupang.list_products': [
    'status',
    'seller_product_name',
    'max_per_page',
    'next_token',
  ],
  'coupang.list_inquiries': [
    'start_date',
    'end_date',
    'answered_type',
    'page_size',
    'page_num',
  ],
  'coupang.list_call_center_inquiries': [
    'start_date',
    'end_date',
    'partner_counseling_status',
    'page_size',
    'page_num',
  ],
};

const token = (value) =>
  typeof value === 'string' && /^[\w=+/.-]{1,2000}$/.test(value);
const span = (from, to, days) =>
  isDate(from) &&
  isDate(to) &&
  from <= to &&
  (Date.parse(to) - Date.parse(from)) / DAY_MS <= days;

// Validates a tool call's input and fills its defaults. Returns the input, or null when invalid.
export function parseInput(toolId, input) {
  if (!Object.hasOwn(FIELDS, toolId) || !isObject(input)) return null;
  if (Object.keys(input).some((key) => !FIELDS[toolId].includes(key)))
    return null;
  const { next_token, page_num = 1, status } = input;
  if (next_token !== undefined && !token(next_token)) return null;
  const withToken = next_token === undefined ? {} : { next_token };
  if (toolId === 'coupang.get_order')
    return typeof input.shipment_box_id === 'string' &&
      /^\d{1,20}$/.test(input.shipment_box_id)
      ? { shipment_box_id: input.shipment_box_id }
      : null;
  if (toolId === 'coupang.list_orders') {
    const { created_from, created_to, max_per_page = 50 } = input;
    return span(created_from, created_to, 31) &&
      ORDER_STATUSES.includes(status) &&
      isInt(max_per_page, 1, 50)
      ? { created_from, created_to, status, max_per_page, ...withToken }
      : null;
  }
  if (toolId === 'coupang.list_products') {
    const { seller_product_name, max_per_page = 100 } = input;
    if (
      !isInt(max_per_page, 1, 100) ||
      (status !== undefined && !PRODUCT_STATUSES.includes(status)) ||
      (seller_product_name !== undefined &&
        (typeof seller_product_name !== 'string' ||
          !seller_product_name.isWellFormed() ||
          seller_product_name.length < 1 ||
          seller_product_name.length > 20))
    )
      return null;
    return {
      max_per_page,
      ...(status === undefined ? {} : { status }),
      ...(seller_product_name === undefined ? {} : { seller_product_name }),
      ...withToken,
    };
  }
  const { start_date, end_date } = input;
  if (!span(start_date, end_date, 7) || !isInt(page_num, 1, 100000))
    return null;
  if (toolId === 'coupang.list_inquiries') {
    const { answered_type = 'ALL', page_size = 50 } = input;
    return ANSWERED_TYPES.includes(answered_type) && isInt(page_size, 1, 50)
      ? { start_date, end_date, answered_type, page_size, page_num }
      : null;
  }
  const { partner_counseling_status = 'NONE', page_size = 30 } = input;
  return COUNSELING_STATUSES.includes(partner_counseling_status) &&
    isInt(page_size, 1, 30)
    ? {
        start_date,
        end_date,
        partner_counseling_status,
        page_size,
        page_num,
      }
    : null;
}

// Fixed allowlists: no orderer, receiver, safe number, address, postcode, delivery note, customs data, buyer phone or email.
// Money Coupang sends as { units, nanos } passes through unchanged.
const pick = (source, keys) => {
  const out = {};
  if (isObject(source))
    for (const key of keys)
      if (source[key] !== undefined) out[key] = source[key];
  return out;
};
const ORDER = [
  'shipmentBoxId',
  'orderId',
  'orderedAt',
  'paidAt',
  'status',
  'shippingPrice',
  'deliveryCompanyName',
  'invoiceNumber',
];
const ITEM = [
  'sellerProductId',
  'productId',
  'vendorItemId',
  'vendorItemName',
  'shippingCount',
  'cancelCount',
  'salesPrice',
  'orderPrice',
  'externalVendorSkuCode',
];
const PRODUCT = [
  'sellerProductId',
  'sellerProductName',
  'productId',
  'displayCategoryCode',
  'categoryId',
  'brand',
  'statusName',
  'createdAt',
  'saleStartedAt',
  'saleEndedAt',
];
const INQUIRY = [
  'inquiryId',
  'productId',
  'sellerProductId',
  'vendorItemId',
  'content',
  'inquiryAt',
  'orderIds',
];
const CALL_CENTER = [
  'inquiryId',
  'csPartnerCounselingStatus',
  'vendorItemId',
  'answeredAt',
  'itemName',
  'receiptCategory',
  'content',
  'inquiryAt',
  'orderId',
];
const ONLINE_ANSWER = [
  'inquiryCommentId',
  'inquiryId',
  'content',
  'inquiryCommentAt',
];
const REPLY = ['answerId', 'content', 'replyAt'];
const shapeOrder = (entry) => ({
  ...pick(entry, ORDER),
  items: (Array.isArray(entry?.orderItems) ? entry.orderItems : []).map(
    (item) => pick(item, ITEM),
  ),
});
const shapeInquiry = (keys, source, answerKeys) => (entry) => {
  const answers = entry?.[source];
  return {
    ...pick(entry, keys),
    ...(Array.isArray(answers)
      ? { answers: answers.map((answer) => pick(answer, answerKeys)) }
      : {}),
  };
};
// Coupang answers { code, message, data, nextToken? }, with data a list, or { content: [...], pagination } for inquiries.
const rows = (body) => {
  const found = Array.isArray(body?.data) ? body.data : body?.data?.content;
  return Array.isArray(found) && found.every(isObject) ? found : null;
};
const paging = (body) => ({
  ...(body?.nextToken ? { next_token: String(body.nextToken) } : {}),
  ...pick(body?.data?.pagination, [
    'currentPage',
    'totalPages',
    'totalElements',
    'countPerPage',
  ]),
});
const list = (shape) => (body) => {
  const found = rows(body);
  return found && { items: found.map(shape), pagination: paging(body) };
};

// Each tool's request and how its body is shaped. `shape` returns null for a body that is not what Coupang documents.
const TOOLS = {
  'coupang.list_orders': {
    path: (vendor) => `${ORDERS}/${vendor}/ordersheets`,
    query: (i) => [
      ['createdAtFrom', `${i.created_from}+09:00`],
      ['createdAtTo', `${i.created_to}+09:00`],
      ['status', i.status],
      ['maxPerPage', i.max_per_page],
      ...(i.next_token ? [['nextToken', i.next_token]] : []),
    ],
    shape: list(shapeOrder),
  },
  'coupang.get_order': {
    path: (vendor, i) =>
      `${ORDERS}/${vendor}/ordersheets/${encodeURIComponent(i.shipment_box_id)}`,
    query: () => [],
    shape: (body) => {
      const found = isObject(body?.data) ? [body.data] : rows(body);
      return found && { items: found.map(shapeOrder) };
    },
  },
  'coupang.list_products': {
    path: () => PRODUCTS,
    query: (i, vendor) => [
      ['vendorId', vendor],
      ...(i.next_token ? [['nextToken', i.next_token]] : []),
      ['maxPerPage', i.max_per_page],
      ...(i.seller_product_name
        ? [['sellerProductName', i.seller_product_name]]
        : []),
      ...(i.status ? [['status', i.status]] : []),
    ],
    shape: list((entry) => pick(entry, PRODUCT)),
  },
  'coupang.list_inquiries': {
    path: (vendor) => `${ORDERS}/${vendor}/onlineInquiries`,
    query: (i, vendor) => [
      ['vendorId', vendor],
      ['inquiryStartAt', i.start_date],
      ['inquiryEndAt', i.end_date],
      ['answeredType', i.answered_type],
      ['pageSize', i.page_size],
      ['pageNum', i.page_num],
    ],
    shape: list(shapeInquiry(INQUIRY, 'commentDtoList', ONLINE_ANSWER)),
  },
  'coupang.list_call_center_inquiries': {
    path: (vendor) => `${ORDERS}/${vendor}/callCenterInquiries`,
    query: (i, vendor) => [
      ['vendorId', vendor],
      ['inquiryStartAt', i.start_date],
      ['inquiryEndAt', i.end_date],
      ['partnerCounselingStatus', i.partner_counseling_status],
      ['pageSize', i.page_size],
      ['pageNum', i.page_num],
    ],
    shape: list(shapeInquiry(CALL_CENTER, 'replies', REPLY)),
  },
};

// A query value: percent-encoded, including !'()* (which encodeURIComponent leaves), so the signed string is what is sent;
// except the colon of `+09:00` (Coupang's examples send `%2B09:00`).
const encode = (value) =>
  encodeURIComponent(value)
    .replaceAll('%3A', ':')
    .replace(
      /[!'()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
const hex = (buffer) =>
  [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

// Coupang's signed-date: UTC yyMMdd'T'HHmmss'Z'.
export const signedDate = (now = new Date()) => {
  const iso = now.toISOString();
  return `${iso.slice(2, 10).replaceAll('-', '')}T${iso.slice(11, 19).replaceAll(':', '')}Z`;
};
// Signs `date + METHOD + path + query` (no `?`) with HMAC-SHA256 over the secret key; returns the Authorization header.
export async function authorization(accessKey, secretKey, method, path, query) {
  const date = signedDate();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = hex(
    await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(`${date}${method}${path}${query}`),
    ),
  );
  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${date}, signature=${signature}`;
}

// 401 is a bad, expired or reissued key (or signature); 403 is an address that is not registered in Wing.
function refusal(status) {
  if (status === 401) return fail(403, 'provider_key_invalid');
  if (status === 403) return fail(403, 'provider_ip_blocked');
  if (status === 429) return fail(429, 'provider_rate_limited');
  return fail(502, 'provider_error');
}

// `input` comes from parseInput.
export async function run(toolId, input, secrets, fetcher = fetch) {
  const { accessKey, secretKey, vendorId } = secrets ?? {};
  if (!accessKey || !secretKey || !vendorId)
    return fail(503, 'provider_not_configured', 0);
  // The access key is sent in a header, where fetch throws on a line break or a non-ASCII character.
  if (!VENDOR_ID.test(vendorId) || !/^[\x21-\x7e]+$/.test(accessKey))
    return fail(403, 'provider_key_invalid', 0);
  const tool = TOOLS[toolId];
  const path = tool.path(vendorId, input);
  // Built once: the same string is signed and sent.
  const query = tool
    .query(input, vendorId)
    .map(([name, value]) => `${name}=${encode(value)}`)
    .join('&');
  let response;
  let body;
  try {
    response = await fetcher(`${BASE}${path}${query ? `?${query}` : ''}`, {
      method: 'GET',
      headers: {
        'x-requested-by': vendorId,
        authorization: await authorization(
          accessKey,
          secretKey,
          'GET',
          path,
          query,
        ),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.json().catch(() => null);
  } catch {
    return fail(502, 'provider_unavailable');
  }
  if (!response.ok) return refusal(response.status);
  // Business failures often come as HTTP 200 with code "ERROR".
  if (body?.code === 'ERROR') return fail(502, 'provider_error');
  const data = tool.shape(body);
  return data
    ? { status: 200, data, providerAttempts: 1 }
    : fail(502, 'provider_error');
}
