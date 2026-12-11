// Popbill (팝빌) REST calls on the workspace's own LinkHub partner credentials. Every call first asks LinkHub's auth server for a
// session token, signed with Web Crypto (the scheme of Popbill's official node-linkhub SDK, TokenBuilder.js), then calls the API with it.
// An integration has no store and must not cache, so a token is requested per tool call and never logged.
// Popbill's reply bodies are never forwarded: failures become stable codes, and only the fields a tool declares are returned.

const AUTH = 'https://auth.linkhub.co.kr';
const ENVIRONMENTS = {
  live: { service: 'POPBILL', api: 'https://popbill.linkhub.co.kr' },
  test: { service: 'POPBILL_TEST', api: 'https://popbill-test.linkhub.co.kr' },
};
// member is always required; 110 is the tax invoice API, 111 the 홈택스 collection API.
const SCOPES = ['member', '110', '111'];

const encoder = new TextEncoder();
const base64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
// A collection job id: 18 letters or digits.
const JOB_ID = /^[A-Za-z0-9]{18}$/;
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (status, error) => ({ status, error, providerAttempts: 1 });

// shortcut: codes mapped from Popbill's error-code page by hand, not observed; check against a sandbox before relying on them.
// Popbill's error codes (developers.popbill.com/error-code), grouped into the stable codes. Anything else is provider_error.
// A rejected signature or LinkID, or a business number that is no linked member of that LinkID: the key itself is wrong.
const KEY_INVALID = [
  -99010005, -99010006, -99010007, -99010008, -99010015, -99010019, -99010020,
  -99002004, -99003004, -99003008, -99003015, -99004002, -99004003, -99004021,
  -10000010, -10000011, -10000012, -10000014, -10000015,
];
// The API product or scope was not agreed with Popbill for this partner, the member is restricted, or the IP is not allowed.
const NOT_APPROVED = [
  -99910002, -99010016, -99010012, -99010013, -99010014, -99910006, -99000030,
  -99000031, -10000029, -99000011,
];
const RATE_LIMITED = [-10010032];
// The invoice or job asked for does not exist.
const NOT_FOUND = [-11000000, -11000005, -11101001];
// A date or range Popbill refused (outside its search or collection limits).
const INVALID_INPUT = [
  -11001119, -11101010, -11101019, -11101020, -11101021, -11101028, -11110004,
  -10010013, -10010034, -10010035,
];
const mapped = (code) =>
  KEY_INVALID.includes(code)
    ? fail(403, 'provider_key_invalid')
    : NOT_APPROVED.includes(code)
      ? fail(403, 'provider_key_not_approved')
      : RATE_LIMITED.includes(code)
        ? fail(429, 'provider_rate_limited')
        : NOT_FOUND.includes(code)
          ? fail(404, 'not_found')
          : INVALID_INPUT.includes(code)
            ? fail(400, 'invalid_input')
            : fail(502, 'provider_error');

// LinkHub's token signature (node-linkhub TokenBuilder.js): base64(HMAC-SHA256(base64-decoded SecretKey, message)), where message is
// POST, base64(SHA-256(body)), the date, the forwarded IP (when sent), the API version and the token path, one per line.
// `body` must be the exact string that is sent.
export async function authorization(
  linkId,
  secretKey,
  service,
  body,
  date,
  forwarded = '*',
) {
  const digest = base64(
    await crypto.subtle.digest('SHA-256', encoder.encode(body)),
  );
  const message = [
    'POST',
    digest,
    date,
    ...(forwarded ? [forwarded] : []),
    '2.0',
    `/${service}/Token`,
  ].join('\n');
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(atob(secretKey), (char) => char.charCodeAt(0)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(message),
  );
  return `LINKHUB ${linkId} ${base64(signature)}`;
}

// The saved key's fields, checked before anything is sent; a malformed key is as good as a rejected one.
function credentials(secrets) {
  const { linkId, secretKey, mode } = secrets ?? {};
  const corpNum =
    typeof secrets?.corpNum === 'string'
      ? secrets.corpNum.replace(/-/g, '')
      : '';
  const environment = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  return typeof linkId === 'string' &&
    typeof secretKey === 'string' &&
    /^[A-Za-z0-9_.-]{1,50}$/.test(linkId) &&
    /^[A-Za-z0-9+/]{8,200}={0,2}$/.test(secretKey) &&
    /^\d{10}$/.test(corpNum) &&
    Object.hasOwn(ENVIRONMENTS, environment)
    ? { linkId, secretKey, corpNum, ...ENVIRONMENTS[environment] }
    : null;
}

// One request. Resolves { data } (a JSON object, or an array when `array` is set) or { failure }.
async function send(fetcher, url, init, array = false) {
  try {
    const response = await fetcher(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 429)
      return { failure: fail(429, 'provider_rate_limited') };
    const data = await response.json().catch(() => null);
    if (!response.ok)
      return {
        failure:
          isObject(data) && Number.isInteger(data.code)
            ? mapped(data.code)
            : fail(502, 'provider_error'),
      };
    return isObject(data) || (array && Array.isArray(data))
      ? { data }
      : { failure: fail(502, 'provider_error') };
  } catch {
    return { failure: fail(502, 'provider_unavailable') };
  }
}

// Signs in and hands `work(get, post, creds)` authenticated requests (a path on the API host, or on `base`); `work` returns a tool result or { failure }.
export async function withSession(secrets, fetcher, work) {
  const creds = credentials(secrets);
  if (!creds)
    return { status: 403, error: 'provider_key_invalid', providerAttempts: 0 };
  const body = JSON.stringify({ access_id: creds.corpNum, scope: SCOPES });
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let header;
  try {
    header = await authorization(
      creds.linkId,
      creds.secretKey,
      creds.service,
      body,
      now,
    );
  } catch {
    return { status: 403, error: 'provider_key_invalid', providerAttempts: 0 };
  }
  const token = await send(fetcher, `${AUTH}/${creds.service}/Token`, {
    method: 'POST',
    headers: {
      Authorization: header,
      'Content-Type': 'application/json',
      'x-lh-date': now,
      'x-lh-version': '2.0',
      'x-lh-forwarded': '*',
    },
    body,
  });
  if (token.failure) return token.failure;
  if (typeof token.data.session_token !== 'string')
    return fail(502, 'provider_error');
  const headers = { Authorization: `Bearer ${token.data.session_token}` };
  const call =
    (method) =>
    (path, base = creds.api, array = false) =>
      send(
        fetcher,
        `${base}${path}`,
        {
          method,
          headers:
            method === 'POST'
              ? { ...headers, 'Content-Type': 'application/json' }
              : headers,
        },
        array,
      );
  const result = await work(call('GET'), call('POST'), creds);
  return result.failure ?? result;
}

const ok = (data) => ({ status: 200, data, providerAttempts: 1 });
const text = (value) => (typeof value === 'string' ? value : null);
const number = (value) =>
  Number.isFinite(Number(value)) && value !== '' && value !== null
    ? Number(value)
    : null;

// A party is kept only when it is a business (a 10-digit business number): an individual's number is a resident registration number.
const party = (item, prefix) =>
  /^\d{10}$/.test(item[`${prefix}CorpNum`])
    ? {
        corp_num: item[`${prefix}CorpNum`],
        corp_name: text(item[`${prefix}CorpName`]),
        ...(item[`${prefix}MgtKey`] === undefined
          ? {}
          : { mgt_key: text(item[`${prefix}MgtKey`]) }),
      }
    : null;

// A Popbill-made tax invoice (Search and GetInfo): parties, dates, amounts, tax type, status and the NTS confirmation number.
// Contact names, emails, phone numbers, the CEO names and free text are left out.
const invoice = (item) => ({
  item_key: text(item.itemKey),
  nts_confirm_number: text(item.ntsconfirmNum),
  write_date: text(item.writeDate),
  issue_date_time: text(item.issueDT),
  issue_type: text(item.issueType),
  tax_type: text(item.taxType),
  purpose_type: text(item.purposeType),
  supply_cost_total: text(item.supplyCostTotal),
  tax_total: text(item.taxTotal),
  state_code: number(item.stateCode),
  nts_result: text(item.ntsresult),
  nts_send_date_time: text(item.ntssendDT),
  modify_code: number(item.modifyCode),
  supplier: party(item, 'invoicer'),
  buyer: party(item, 'invoicee'),
  trustee: party(item, 'trustee'),
});

// A collected 홈택스 invoice (HTTaxinvoice Search).
const collected = (item) => ({
  nts_confirm_number: text(item.ntsconfirmNum),
  write_date: text(item.writeDate),
  issue_date: text(item.issueDate),
  send_date: text(item.sendDate),
  invoice_type: text(item.invoiceType),
  tax_type: text(item.taxType),
  purpose_type: text(item.purposeType),
  supply_cost_total: text(item.supplyCostTotal),
  tax_total: text(item.taxTotal),
  total_amount: text(item.totalAmount),
  modified: item.modifyYN === true,
  original_nts_confirm_number: text(item.orgNTSConfirmNum) || null,
  supplier: party(item, 'invoicer'),
  buyer: party(item, 'invoicee'),
  trustee: party(item, 'trustee'),
});

const page = (data, shape) =>
  Array.isArray(data.list) && data.list.every(isObject)
    ? ok({
        total: number(data.total),
        page: number(data.pageNum),
        per_page: number(data.perPage),
        page_count: number(data.pageCount),
        invoices: data.list.map(shape),
      })
    : fail(502, 'provider_error');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (value) =>
  typeof value === 'string' &&
  DATE.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
const compact = (value) => value.replaceAll('-', '');
const only = (input, keys) =>
  isObject(input) && Object.keys(input).every((key) => keys.includes(key));
const DIRECTIONS = ['sell', 'buy', 'trustee'];
const integer = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;
const range = (input) =>
  date(input.start_date) &&
  date(input.end_date) &&
  input.start_date <= input.end_date;
const paging = (input, max) => {
  const { page = 1, per_page = 50 } = input;
  return integer(page, 1, 100000) && integer(per_page, 1, max)
    ? { Page: String(page), PerPage: String(per_page) }
    : null;
};

// One date-range input: direction, a date type from `types` (default `fallback`), the range, and (when `paged`) the paging.
const parseRange = (types, fallback, paged) => (input) => {
  const { direction, date_type = fallback } = input ?? {};
  const paging_ = paged ? paging(input ?? {}, 200) : {};
  return only(input, [
    'direction',
    'date_type',
    'start_date',
    'end_date',
    ...(paged ? ['page', 'per_page'] : []),
  ]) &&
    DIRECTIONS.includes(direction) &&
    types.includes(date_type) &&
    range(input) &&
    paging_
    ? {
        direction,
        date_type,
        start_date: input.start_date,
        end_date: input.end_date,
        ...paging_,
      }
    : null;
};
export const parseSearch = parseRange(
  ['write', 'issue', 'register'],
  'write',
  true,
);
export const parseRequestJob = parseRange(
  ['write', 'issue', 'send'],
  'send',
  false,
);

export const parseInvoice = (input) =>
  only(input, ['direction', 'mgt_key']) &&
  DIRECTIONS.includes(input.direction) &&
  typeof input.mgt_key === 'string' &&
  /^[A-Za-z0-9_-]{1,24}$/.test(input.mgt_key)
    ? { direction: input.direction, mgt_key: input.mgt_key }
    : null;

export const parseJob = (input) => {
  const paged = paging(input ?? {}, 200);
  return only(input, ['job_id', 'page', 'per_page']) &&
    typeof input.job_id === 'string' &&
    JOB_ID.test(input.job_id) &&
    paged
    ? { job_id: input.job_id, ...paged }
    : null;
};

export const parseNone = (input) => (only(input ?? {}, []) ? {} : null);

export const getBalance = (secrets, fetcher) =>
  withSession(secrets, fetcher, async (get, post, creds) => {
    const point = await get(`/${creds.service}/Point`, AUTH);
    if (point.failure) return point;
    const remain = number(point.data.remainPoint);
    return remain === null
      ? fail(502, 'provider_error')
      : ok({
          remain_points: remain,
          postpaid_used_points: number(point.data.defUsedPoint) ?? 0,
        });
  });

const DATE_TYPES = { write: 'W', issue: 'I', register: 'R', send: 'S' };

export const searchInvoices = (input, secrets, fetcher) =>
  withSession(secrets, fetcher, async (get) => {
    const query = new URLSearchParams({
      DType: DATE_TYPES[input.date_type],
      SDate: compact(input.start_date),
      EDate: compact(input.end_date),
      Page: input.Page,
      PerPage: input.PerPage,
    });
    const found = await get(
      `/Taxinvoice/${input.direction.toUpperCase()}?${query}`,
    );
    return found.failure ?? page(found.data, invoice);
  });

export const getInvoice = (input, secrets, fetcher) =>
  withSession(secrets, fetcher, async (get) => {
    const found = await get(
      `/Taxinvoice/${input.direction.toUpperCase()}/${input.mgt_key}`,
    );
    return found.failure ?? ok(invoice(found.data));
  });

export const requestJob = (input, secrets, fetcher) =>
  withSession(secrets, fetcher, async (get, post) => {
    const query = new URLSearchParams({
      DType: DATE_TYPES[input.date_type],
      SDate: compact(input.start_date),
      EDate: compact(input.end_date),
    });
    const started = await post(
      `/HomeTax/Taxinvoice/${input.direction.toUpperCase()}?${query}`,
    );
    if (started.failure) return started;
    return JOB_ID.test(started.data.jobID)
      ? ok({ job_id: started.data.jobID })
      : fail(502, 'provider_error');
  });

// jobState 1 waiting, 2 running, 3 done; errorCode 1 is a successful collection, anything else a failed one.
const STATES = { __proto__: null, 1: 'waiting', 2: 'running' };

// A job's state: waiting or running, or once finished done or failed; null for a state Popbill does not document.
const jobStatus = (jobState, errorCode) =>
  String(jobState) === '3'
    ? Number(errorCode) === 1
      ? 'done'
      : 'failed'
    : (STATES[jobState] ?? null);

export const getJob = (input, secrets, fetcher) =>
  withSession(secrets, fetcher, async (get) => {
    const state = await get(`/HomeTax/Taxinvoice/${input.job_id}/State`);
    if (state.failure) return state;
    const { jobState, errorCode, collectCount } = state.data;
    const job = {
      job_id: input.job_id,
      state: jobStatus(jobState, errorCode),
      collected_count: number(collectCount),
      error_code: number(errorCode),
      invoices: [],
    };
    if (!job.state) return fail(502, 'provider_error');
    if (job.state !== 'done' || job.collected_count === 0) return ok(job);
    const query = new URLSearchParams({
      Type: '',
      Page: input.Page,
      PerPage: input.PerPage,
    });
    const found = await get(`/HomeTax/Taxinvoice/${input.job_id}?${query}`);
    if (found.failure) return found;
    const listed = page(found.data, collected);
    return listed.status === 200 ? ok({ ...job, ...listed.data }) : listed;
  });

// ListActiveJob (GET /HomeTax/Taxinvoice/JobList): the collection jobs this business requested recently, a JSON array.
const QUERY_DIRECTIONS = {
  __proto__: null,
  매출: 'sell',
  매입: 'buy',
  수탁: 'trustee',
};
const QUERY_DATE_TYPES = {
  __proto__: null,
  WriteDate: 'write',
  IssueDate: 'issue',
  SendDate: 'send',
};
// Popbill's yyyyMMdd and yyyyMMddHHmmss (KST), as YYYY-MM-DD and an ISO 8601 time with the +09:00 offset; null when malformed.
const day8 = (value) =>
  typeof value === 'string' && /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`
    : null;
const time14 = (value) =>
  typeof value === 'string' && /^\d{14}$/.test(value)
    ? `${day8(value.slice(0, 8))}T${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12)}+09:00`
    : null;

export const listJobs = (secrets, fetcher) =>
  withSession(secrets, fetcher, async (get) => {
    const found = await get('/HomeTax/Taxinvoice/JobList', undefined, true);
    if (found.failure) return found;
    if (!Array.isArray(found.data) || !found.data.every(isObject))
      return fail(502, 'provider_error');
    const jobs = found.data.map((item) => ({
      job_id: text(item.jobID),
      state: jobStatus(item.jobState, item.errorCode),
      direction: QUERY_DIRECTIONS[item.queryType] ?? null,
      date_type: QUERY_DATE_TYPES[item.queryDateType] ?? null,
      start_date: day8(item.queryStDate),
      end_date: day8(item.queryEnDate),
      collected_count: number(item.collectCount),
      error_code: number(item.errorCode),
      requested_at: time14(item.regDT),
    }));
    return jobs.every((job) => JOB_ID.test(job.job_id) && job.state)
      ? ok({ jobs })
      : fail(502, 'provider_error');
  });
