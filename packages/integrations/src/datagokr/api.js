import { isObject } from '../schema.js';
// Read-only 공공데이터포털 (data.go.kr) tools on the workspace's own service key. One key works across APIs, but each API needs
// its own usage approval (활용신청), so "not approved" is its own error code. The key goes only into the request URL, which is
// never logged or returned. Provider bodies and messages are never forwarded: failures become stable error codes.
import { readCappedText } from '../read.js';

const API = 'https://apis.data.go.kr/';
const isInt = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;
const fail = (status, error) => ({ status, error, providerAttempts: 1 });
const MAX_REPLY_BYTES = 5_000_000;

// Each tool: its path, the data set it reads (returned as `source` for attribution), and the API's own query parameters.
// `json`: the API takes resultType=json; otherwise it answers XML only.
const APIS = {
  'datagokr.search_companies': {
    path: '1160100/service/GetCorpBasicInfoService_V2/getCorpOutline_V2',
    source: '금융위원회_기업기본정보 (data.go.kr 15043184)',
    json: true,
    maxPageSize: 100,
  },
  'datagokr.list_apartment_trades': {
    path: '1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade',
    source: '국토교통부_아파트 매매 실거래가 자료 (data.go.kr 15126469)',
    json: false,
    // shortcut: the API page states no numOfRows limit; 1000 is a guess, raise it once confirmed on a live key.
    maxPageSize: 1000,
  },
  // This older API takes no resultType; it answers XML by default.
  'datagokr.list_holidays': {
    path: 'B090041/openapi/service/SpcdeInfoService/getRestDeInfo',
    source: '한국천문연구원_특일 정보 (data.go.kr 15012690)',
    json: false,
  },
};
APIS['datagokr.is_business_day'] = APIS['datagokr.list_holidays'];

const thisMonthInKorea = () =>
  new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);

// Validates a datagokr tool call's input. Returns the API's query parameters (without the key and paging names), or null.
export function parseDatagokrInput(toolId, input, month = thisMonthInKorea()) {
  const api = APIS[toolId];
  if (!api || !isObject(input)) return null;
  if (toolId === 'datagokr.list_holidays') {
    const { year, month, ...extra } = input;
    if (Object.keys(extra).length || !isInt(year, 1900, 2100)) return null;
    if (month !== undefined && !isInt(month, 1, 12)) return null;
    // shortcut: the API page marks solMonth required, but a solYear-only request returns the whole year (as community clients use it); if that stops, it fails closed (502/422), then send 12 monthly requests.
    return {
      pageNo: 1,
      numOfRows: 100,
      solYear: String(year),
      ...(month !== undefined
        ? { solMonth: String(month).padStart(2, '0') }
        : {}),
    };
  }
  if (toolId === 'datagokr.is_business_day') {
    const { date, ...extra } = input;
    const day = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
    const parsed = day ? new Date(`${date}T00:00:00Z`) : null;
    if (
      Object.keys(extra).length ||
      !parsed ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== date ||
      !isInt(parsed.getUTCFullYear(), 1900, 2100)
    )
      return null;
    // shortcut: solYear only, see list_holidays above.
    return { pageNo: 1, numOfRows: 100, date, solYear: date.slice(0, 4) };
  }
  const { page = 1, page_size = 10, ...rest } = input;
  if (!isInt(page, 1, 99999) || !isInt(page_size, 1, api.maxPageSize))
    return null;
  const paging = { pageNo: page, numOfRows: page_size };
  if (toolId === 'datagokr.search_companies') {
    const { crno, name, ...extra } = rest;
    if (Object.keys(extra).length || (crno === undefined && name === undefined))
      return null;
    if (
      crno !== undefined &&
      !(typeof crno === 'string' && /^\d{13}$/.test(crno))
    )
      return null;
    if (
      name !== undefined &&
      !(typeof name === 'string' && name.trim() && name.length <= 100)
    )
      return null;
    return {
      ...paging,
      ...(crno !== undefined ? { crno } : {}),
      ...(name !== undefined ? { corpNm: name.trim() } : {}),
    };
  }
  const { region_code, deal_month, ...extra } = rest;
  if (Object.keys(extra).length) return null;
  if (!(typeof region_code === 'string' && /^\d{5}$/.test(region_code)))
    return null;
  // Published from January 2006; a month after this one has no contracts yet.
  if (
    !(
      typeof deal_month === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(deal_month)
    ) ||
    deal_month < '2006-01' ||
    deal_month > month
  )
    return null;
  return {
    ...paging,
    LAWD_CD: region_code,
    DEAL_YMD: deal_month.replace('-', ''),
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) =>
    name[0] === '#'
      ? String.fromCodePoint(
          name[1].toLowerCase() === 'x'
            ? parseInt(name.slice(2), 16)
            : Number(name.slice(1)),
        )
      : (ENTITIES[name] ?? match),
  );
const CDATA = /<!\[CDATA\[([\s\S]*?)\]\]>|[^<]+/g;
const LEAF =
  /<([A-Za-z_][\w.-]*)\s*>((?:[^<]|<!\[CDATA\[[\s\S]*?\]\]>)*)<\/\1>|<([A-Za-z_][\w.-]*)\s*\/>/g;
// Flat elements (<name>text</name> or <name/>) of an XML fragment as an object of strings. CDATA text is taken verbatim.
const leaves = (xml) =>
  Object.fromEntries(
    [...xml.matchAll(LEAF)].map(([, name, text, empty]) =>
      empty
        ? [empty, '']
        : [
            name,
            text
              .replace(CDATA, (part, cdata) => cdata ?? unescape(part))
              .trim(),
          ],
    ),
  );

// data.go.kr's XML: the API's own <response><header>…<body><items><item>, or the gateway's <OpenAPI_ServiceResponse> error.
// Not a general XML parser (no DOMParser in the Worker): it reads only these flat shapes, and returns null for anything else.
// shortcut: an <item> with nested elements is treated as malformed; switch to a real parser if a chosen API needs them.
export function parseXml(xml) {
  const gateway =
    /<OpenAPI_ServiceResponse>([\s\S]*)<\/OpenAPI_ServiceResponse>/.exec(xml);
  if (gateway) {
    const header = leaves(gateway[1]);
    return header.returnReasonCode ? { code: header.returnReasonCode } : null;
  }
  const response = /<response>([\s\S]*)<\/response>/.exec(xml);
  const header = response && /<header>([\s\S]*)<\/header>/.exec(response[1]);
  if (!header) return null;
  const { resultCode } = leaves(header[1]);
  if (!resultCode) return null;
  const body = /<body>([\s\S]*)<\/body>/.exec(response[1])?.[1];
  // Success always carries a body; other codes may not.
  if (body === undefined && Number(resultCode) === 0) return null;
  const raw = [...(body ?? '').matchAll(/<item>([\s\S]*?)<\/item>/g)];
  // An unclosed <item>, or one with nested elements, is malformed.
  if (
    raw.length !== (body ?? '').split('<item>').length - 1 ||
    raw.some(([, item]) => item.replace(LEAF, '').includes('<'))
  )
    return null;
  const items = raw.map(([, item]) => leaves(item));
  const outside = leaves((body ?? '').replace(/<items>[\s\S]*<\/items>/, ''));
  return {
    code: resultCode,
    body: {
      totalCount: outside.totalCount,
      pageNo: outside.pageNo,
      numOfRows: outside.numOfRows,
      items,
    },
  };
}

// data.go.kr's JSON: { response: { header: { resultCode }, body: { items: { item: [...] | {...} } | '' } } }, or the gateway's
// error { OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode } } }.
// shortcut: some APIs' Swagger (the KRX ones) shows header and body without the `response` wrapper; both are read until a
// live response settles it.
function parseJson(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const gateway = value?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (isObject(gateway))
    return gateway.returnReasonCode
      ? { code: String(gateway.returnReasonCode) }
      : null;
  const response = isObject(value?.response) ? value.response : value;
  const code = response?.header?.resultCode;
  if (
    !isObject(response) ||
    (typeof code !== 'string' && typeof code !== 'number')
  )
    return null;
  // As in XML, a success always carries a body; without one the reply is malformed, not "no results".
  if (Number(code) === 0 && !isObject(response.body)) return null;
  const body = isObject(response.body) ? response.body : {};
  const item = isObject(body.items) ? body.items.item : undefined;
  const items = item === undefined ? [] : [item].flat();
  if (!items.every(isObject)) return null;
  return { code: String(code), body: { ...body, items } };
}

const number = (value) => {
  const parsed = Number(value);
  return value === '' || value == null || !Number.isInteger(parsed)
    ? null
    : parsed;
};

// Result codes: 00 (or 000) is success and 03 no data, an empty page. The rest are data.go.kr's common codes: 20 access denied,
// 30 key not registered for this API and 31 approval expired mean the key is not approved for this API; 29 blocked IP and 32
// unregistered IP mean data.go.kr refuses the server's address; 22 is the daily quota and 23 the per-second limit. Any other
// code is a provider error.
const NOT_APPROVED = ['20', '30', '31'];
const IP_BLOCKED = ['29', '32'];
const RATE_LIMITED = ['22', '23'];

// `params` come from parseDatagokrInput. data.go.kr reports errors in the body, with HTTP 200 or a non-OK status.
export async function runDatagokr(toolId, params, secrets, fetcher = fetch) {
  if (toolId !== 'datagokr.is_business_day')
    return request(APIS[toolId], params, secrets, fetcher);
  const { date, ...query } = params;
  const base = { date, source: APIS[toolId].source };
  // Saturday counts as not a business day. A weekend needs no holiday data.
  if ([0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()))
    return {
      status: 200,
      data: { ...base, is_business_day: false, reason: 'weekend' },
      providerAttempts: 0,
    };
  const result = await request(APIS[toolId], query, secrets, fetcher);
  if (result.error) return result;
  // Every published year lists at least 1 January, so an empty year means the data is not out yet: never answer "business day".
  if (!result.data.items.length) return fail(422, 'holiday_data_unavailable');
  // Fail closed: a reply that reports more records than it returned may be missing the date.
  if (result.data.total_count > result.data.items.length)
    return fail(502, 'provider_error');
  const holiday = result.data.items.find(
    (item) =>
      item.isHoliday === 'Y' && item.locdate === date.replaceAll('-', ''),
  );
  return {
    ...result,
    data: {
      ...base,
      is_business_day: !holiday,
      reason: holiday ? 'holiday' : 'weekday',
      ...(holiday ? { holiday_name: holiday.dateName ?? '' } : {}),
    },
  };
}

// URLSearchParams encodes the key exactly once, which is what data.go.kr expects of the decoded key. A pasted URL-encoded key
// (it has %XX; a decoded key never does) is decoded first, since encoding it again fails with code 30. data.go.kr shows each
// key twice, encoded and decoded. A key that is not valid percent-encoding is sent as entered.
export function decodedKey(key) {
  try {
    return key.includes('%') ? decodeURIComponent(key) : key;
  } catch {
    return key;
  }
}

// One data.go.kr call, shared by every integration on a data.go.kr key. `api` is { path, source, json }; `params` must
// include pageNo and numOfRows.
export async function request(api, params, secrets, fetcher = fetch) {
  const url = new URL(api.path, API);
  url.searchParams.set('serviceKey', decodedKey(secrets.serviceKey));
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, String(value));
  if (api.json) url.searchParams.set('resultType', 'json');
  let response;
  let text;
  try {
    response = await fetcher(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    try {
      text = await readCappedText(response, MAX_REPLY_BYTES);
    } catch (error) {
      // An error status maps by itself when its body cannot be read.
      if (response.ok) throw error;
      text = null;
    }
  } catch {
    return fail(502, 'provider_unavailable');
  }
  // Gateway errors are XML even when JSON was asked for, and carry a non-OK status; JSON when it was asked for.
  let parsed = null;
  try {
    if (text !== null)
      parsed = text.trimStart().startsWith('<')
        ? parseXml(text)
        : parseJson(text);
  } catch {
    parsed = null; // e.g. an out-of-range numeric entity
  }
  const code = !parsed
    ? null
    : /^\d+$/.test(parsed.code)
      ? String(Number(parsed.code))
      : parsed.code;
  // A code the body names wins over the status; the codes that mean success do not, so an error status is never a success.
  if (IP_BLOCKED.includes(code)) return fail(403, 'provider_ip_blocked');
  if (NOT_APPROVED.includes(code))
    return fail(403, 'provider_key_not_approved');
  if (RATE_LIMITED.includes(code)) return fail(429, 'provider_rate_limited');
  // shortcut: with no recognised code, 401/403 are read as "not approved" and 429 as the quota (seen in community clients).
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      return fail(403, 'provider_key_not_approved');
    if (response.status === 429) return fail(429, 'provider_rate_limited');
    return fail(502, 'provider_error');
  }
  // A gateway reply has no body: its no-data code 03 is an empty page too, but a success without a body is malformed.
  if (code !== '3' && (code !== '0' || !parsed.body))
    return fail(502, 'provider_error');
  const { body = { items: [] } } = parsed;
  const items = code === '3' ? [] : body.items;
  return {
    status: 200,
    data: {
      total_count: number(body.totalCount) ?? items.length,
      page: number(body.pageNo) ?? params.pageNo,
      page_size: number(body.numOfRows) ?? params.numOfRows,
      items,
      source: api.source,
    },
    providerAttempts: 1,
  };
}
