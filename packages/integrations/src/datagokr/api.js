import { isDate, isObject } from '../schema.js';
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

// 기상청_단기예보 조회서비스: one operation per kind. `now` is the 초단기실황, `short` the 초단기예보 and `forecast` the 단기예보.
const WEATHER_PATH = '1360000/VilageFcstInfoService_2.0/';
const WEATHER_OPS = {
  now: 'getUltraSrtNcst',
  short: 'getUltraSrtFcst',
  forecast: 'getVilageFcst',
};
const WEATHER_SOURCE = '기상청_단기예보 조회서비스 (data.go.kr 15084084)';
// 한국관광공사 TourAPI 4.0: the Korean and the English service share operation names but not content type ids.
const TOURISM_SERVICES = {
  ko: {
    path: 'B551011/KorService2/',
    source: '한국관광공사_국문 관광정보 서비스_GW (data.go.kr 15101578)',
    types: {
      attraction: '12',
      culture: '14',
      festival: '15',
      leisure: '28',
      lodging: '32',
      shopping: '38',
      food: '39',
    },
  },
  en: {
    path: 'B551011/EngService2/',
    source: '한국관광공사_영문 관광정보서비스_GW (data.go.kr 15101753)',
    types: {
      attraction: '76',
      culture: '78',
      festival: '85',
      leisure: '75',
      lodging: '80',
      shopping: '79',
      food: '82',
    },
  },
};
export const TOURISM_CONTENT_TYPES = Object.keys(TOURISM_SERVICES.ko.types);
const TOURISM_FIXED = { MobileOS: 'ETC', MobileApp: 'Gori', _type: 'json' };
for (const id of [
  'datagokr.get_weather_forecast',
  'datagokr.search_tourism',
  'datagokr.get_tourism_detail',
])
  APIS[id] = { maxPageSize: 100 };

const thisMonthInKorea = () =>
  new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);

// The KMA 5 km grid (nx, ny) of a point, by the Lambert conformal conic formula KMA publishes (RE 6371.00877 km, GRID 5 km,
// SLAT1 30, SLAT2 60, OLON 126, OLAT 38, XO 43, YO 136). Returns null outside South Korea's grid (nx 1..149, ny 1..253).
export function toKmaGrid(latitude, longitude) {
  const rad = Math.PI / 180;
  const re = 6371.00877 / 5;
  const [slat1, slat2, olon, olat] = [30 * rad, 60 * rad, 126 * rad, 38 * rad];
  const tan = (lat) => Math.tan(Math.PI / 4 + lat / 2);
  const sn =
    Math.log(Math.cos(slat1) / Math.cos(slat2)) /
    Math.log(tan(slat2) / tan(slat1));
  const sf = (tan(slat1) ** sn * Math.cos(slat1)) / sn;
  const ro = (re * sf) / tan(olat) ** sn;
  const ra = (re * sf) / tan(latitude * rad) ** sn;
  let theta = longitude * rad - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  const nx = Math.floor(ra * Math.sin(theta) + 43 + 0.5);
  const ny = Math.floor(ro - ra * Math.cos(theta) + 136 + 0.5);
  return nx >= 1 && nx <= 149 && ny >= 1 && ny <= 253 ? { nx, ny } : null;
}

// KMA's latest published base_date and base_time (KST) at `now`: a forecast release is out about 10 minutes after its hour,
// an observation (HH00) after HH10, a very-short-term forecast (HH30) after HH45.
export function kmaBaseTime(kind, now) {
  const pad = (n) => String(n).padStart(2, '0');
  const at = (ms) => new Date(now.getTime() + 9 * 3600e3 - ms);
  let t;
  let hour;
  let minute = '00';
  if (kind === 'forecast') {
    t = at(10 * 60e3);
    const release = [23, 20, 17, 14, 11, 8, 5, 2].find(
      (h) => h <= t.getUTCHours(),
    );
    hour = release ?? 23;
    if (release === undefined) t = new Date(t.getTime() - 24 * 3600e3);
  } else if (kind === 'now') {
    t = at(10 * 60e3);
    hour = t.getUTCHours();
  } else {
    t = at(15 * 60e3);
    minute = '30';
    if (t.getUTCMinutes() < 30) t = new Date(t.getTime() - 3600e3);
    hour = t.getUTCHours();
  }
  return {
    base_date: t.toISOString().slice(0, 10).replaceAll('-', ''),
    base_time: `${pad(hour)}${minute}`,
  };
}

const isLanguage = (value) =>
  typeof value === 'string' && Object.hasOwn(TOURISM_SERVICES, value);
const inRange = (value, min, max) =>
  typeof value === 'number' && value >= min && value <= max;

// Validates a datagokr tool call's input. Returns the API's query parameters (without the key and paging names), or null.
// `now` is the clock for the weather release time.
export function parseDatagokrInput(
  toolId,
  input,
  month = thisMonthInKorea(),
  now = new Date(),
) {
  const api = APIS[toolId];
  if (!api || !isObject(input)) return null;
  if (toolId === 'datagokr.get_weather_forecast') {
    const { latitude, longitude, kind = 'forecast', ...extra } = input;
    if (
      Object.keys(extra).length ||
      typeof kind !== 'string' ||
      !Object.hasOwn(WEATHER_OPS, kind) ||
      !inRange(latitude, 32, 39.5) ||
      !inRange(longitude, 124, 132.5)
    )
      return null;
    const grid = toKmaGrid(latitude, longitude);
    if (!grid) return null;
    return {
      kind,
      pageNo: 1,
      numOfRows: kind === 'forecast' ? 2000 : 100,
      ...kmaBaseTime(kind, now),
      ...grid,
    };
  }
  if (toolId === 'datagokr.get_tourism_detail') {
    const { content_id, language = 'ko', ...extra } = input;
    if (
      Object.keys(extra).length ||
      !isLanguage(language) ||
      !(typeof content_id === 'string' && /^\d{1,12}$/.test(content_id))
    )
      return null;
    return { language, pageNo: 1, numOfRows: 1, contentId: content_id };
  }
  if (toolId === 'datagokr.search_tourism') {
    const {
      keyword,
      latitude,
      longitude,
      radius,
      content_type,
      language = 'ko',
      page = 1,
      page_size = 10,
      ...extra
    } = input;
    const byLocation = latitude !== undefined || longitude !== undefined;
    if (
      Object.keys(extra).length ||
      !isLanguage(language) ||
      (content_type !== undefined &&
        !(
          typeof content_type === 'string' &&
          Object.hasOwn(TOURISM_SERVICES[language].types, content_type)
        )) ||
      // searchKeyword2 takes no content type and no radius on either service.
      (keyword !== undefined &&
        (content_type !== undefined || radius !== undefined)) ||
      !isInt(page, 1, 99999) ||
      !isInt(page_size, 1, api.maxPageSize) ||
      // Exactly one of a keyword or a location.
      (keyword !== undefined) === byLocation
    )
      return null;
    const params = {
      language,
      pageNo: page,
      numOfRows: page_size,
      ...(content_type
        ? { contentTypeId: TOURISM_SERVICES[language].types[content_type] }
        : {}),
    };
    if (!byLocation)
      return typeof keyword === 'string' &&
        keyword.trim() &&
        keyword.length <= 100
        ? { ...params, keyword: keyword.trim() }
        : null;
    return inRange(latitude, -90, 90) &&
      inRange(longitude, -180, 180) &&
      (radius === undefined || isInt(radius, 1, 20000))
      ? {
          ...params,
          mapX: longitude,
          mapY: latitude,
          radius: radius ?? 1000,
          arrange: 'E', // nearest first, also fills `dist`
        }
      : null;
  }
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

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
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
  if (toolId === 'datagokr.get_weather_forecast')
    return weather(params, secrets, fetcher);
  if (toolId === 'datagokr.search_tourism')
    return tourism('search', params, secrets, fetcher);
  if (toolId === 'datagokr.get_tourism_detail')
    return tourism('detail', params, secrets, fetcher);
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

// One data.go.kr call, shared by every integration on a data.go.kr key. `api` is { path, source, json, fixed? }; `params` must
// include pageNo and numOfRows.
export async function request(api, params, secrets, fetcher = fetch) {
  const url = new URL(api.path, API);
  url.searchParams.set('serviceKey', decodedKey(secrets.serviceKey));
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, String(value));
  if (api.json) url.searchParams.set('resultType', 'json');
  for (const [name, value] of Object.entries(api.fixed ?? {}))
    url.searchParams.set(name, value);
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

const SKY = { 1: 'clear', 3: 'mostly_cloudy', 4: 'overcast' };
const PRECIPITATION_TYPE = {
  0: 'none',
  1: 'rain',
  2: 'rain_snow',
  3: 'snow',
  4: 'shower',
  5: 'drizzle',
  6: 'drizzle_snow',
  7: 'snow_flurry',
};
// KMA words "no rain/snow" in Korean and gives amounts as text ("1.0mm", "30~50mm"); a bare number is mm (the observation).
// "-", "null" and zero also mean none; 미만 is "under" and 이상 "or more".
const amount = (value, unit) =>
  /^(강수없음|적설없음|-|null|0(\.0+)?)$/.test(value)
    ? 'none'
    : /^[\d.]+$/.test(value)
      ? `${value}${unit}`
      : value
          .replace(/^(.+?)\s*미만$/, 'under $1')
          .replace(/^(.+?)\s*이상$/, '$1 or more');
const FIELDS = {
  T1H: ['temperature', Number],
  TMP: ['temperature', Number],
  TMN: ['min_temperature', Number],
  TMX: ['max_temperature', Number],
  SKY: ['sky', (v) => SKY[v]],
  PTY: ['precipitation_type', (v) => PRECIPITATION_TYPE[v]],
  POP: ['precipitation_probability', Number],
  PCP: ['precipitation', (v) => amount(v, 'mm')],
  RN1: ['precipitation', (v) => amount(v, 'mm')],
  SNO: ['snowfall', (v) => amount(v, 'cm')],
  REH: ['humidity', Number],
  WSD: ['wind_speed', Number],
  VEC: ['wind_direction', Number],
};
// The last days of a 단기예보 (글피 after a 02-14 h release, 그글피 after a 17-23 h one) come 3-hourly, and there PCP, SNO and
// WSD are category codes, not amounts.
const EXTENDED = {
  PCP: {
    1: 'light (under 3mm/h)',
    2: 'moderate (3 to under 15mm/h)',
    3: 'heavy (15mm/h or more)',
  },
  SNO: { 1: 'normal (under 1cm/h)', 2: 'heavy (1cm/h or more)' },
  WSD: { 1: 'light', 2: 'moderate', 3: 'strong' },
};
const iso = (date, time) =>
  `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:00+09:00`;

// A plain summary per time slot: the API's rows (one per category) grouped by forecast time.
async function weather({ kind, ...params }, secrets, fetcher) {
  const result = await request(
    {
      path: `${WEATHER_PATH}${WEATHER_OPS[kind]}`,
      source: WEATHER_SOURCE,
      fixed: { dataType: 'JSON' },
    },
    params,
    secrets,
    fetcher,
  );
  if (result.error) return result;
  // No rows means the release is not out yet (KMA is late, or this clock is fast), not "no weather": the caller may retry.
  if (!result.data.items.length) return fail(502, 'provider_unavailable');
  // Fail closed: a forecast cut short by the row limit would look complete.
  if (result.data.total_count > result.data.items.length)
    return fail(502, 'provider_error');
  const slots = new Map();
  const first = new Date(
    `${iso(params.base_date, '0000').slice(0, 10)}T00:00:00Z`,
  );
  first.setUTCDate(first.getUTCDate() + (params.base_time >= '1700' ? 4 : 3));
  const extendedFrom = first.toISOString().slice(0, 10).replaceAll('-', '');
  for (const row of result.data.items) {
    if (!Object.hasOwn(FIELDS, row.category)) continue;
    let [name, convert] = FIELDS[row.category];
    const value = row.fcstValue ?? row.obsrValue;
    if (value == null || value === '') continue;
    const text = String(value);
    // +900 or more, -900 or less is KMA's missing value.
    if (Math.abs(Number(text)) >= 900) continue;
    const [date, time] =
      kind === 'now'
        ? [String(row.baseDate), String(row.baseTime)]
        : [String(row.fcstDate), String(row.fcstTime)];
    const at = iso(date, time);
    if (!isDate(at.slice(0, 10)) || Number.isNaN(Date.parse(at)))
      return fail(502, 'provider_error');
    const codes =
      kind === 'forecast' && date >= extendedFrom && EXTENDED[row.category];
    if (codes) {
      const wind = row.category === 'WSD';
      if (wind) name = 'wind_strength';
      convert = (v) =>
        !wind && amount(v, '') === 'none'
          ? 'none'
          : /^[\d.]+$/.test(v)
            ? codes[v]
            : wind
              ? undefined
              : v;
    }
    const converted = convert(text);
    if (converted === undefined || Number.isNaN(converted)) continue;
    const slot = slots.get(at) ?? { time: at };
    slots.set(at, slot);
    slot[name] = converted;
  }
  return {
    ...result,
    data: {
      kind,
      grid: { nx: params.nx, ny: params.ny },
      base_time: iso(params.base_date, params.base_time),
      items: [...slots.values()].sort((a, b) => a.time.localeCompare(b.time)),
      source: WEATHER_SOURCE,
    },
  };
}

const withoutEmpty = (object) =>
  Object.fromEntries(
    Object.entries(object).filter(([, v]) => v !== '' && v != null),
  );
const coordinate = (value) =>
  value === '' || value == null || !Number.isFinite(Number(value))
    ? null
    : Number(value);
const typeName = (language, id) =>
  Object.entries(TOURISM_SERVICES[language].types).find(
    ([, value]) => value === String(id),
  )?.[0] ?? String(id ?? '');
// TourAPI's overview is HTML text and homepage an anchor tag, either of them sometimes entity-encoded. Only what looks like a
// tag is removed, so "<12 years>" stays.
const decoded = (html) => {
  try {
    return unescape(html);
  } catch {
    return html; // an out-of-range numeric entity: one odd text must not fail the place
  }
};
const plain = (html) =>
  decoded(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .trim();
const HREF = /href=(["'])(.+?)\1/i;
// The link is read before decoding, so an encoded quote inside it does not end it; then again for a fully encoded anchor.
const homepage = (html) =>
  decoded(HREF.exec(html)?.[2] ?? '') ||
  HREF.exec(decoded(html))?.[2] ||
  plain(html);

async function tourism(operation, { language, ...params }, secrets, fetcher) {
  const service = TOURISM_SERVICES[language];
  const name =
    operation === 'detail'
      ? 'detailCommon2'
      : params.keyword
        ? 'searchKeyword2'
        : 'locationBasedList2';
  const result = await request(
    {
      path: service.path + name,
      source: service.source,
      fixed: TOURISM_FIXED,
    },
    params,
    secrets,
    fetcher,
  );
  if (result.error) return result;
  const items = result.data.items.map((item) =>
    withoutEmpty({
      content_id: item.contentid,
      content_type: typeName(language, item.contenttypeid),
      title: item.title,
      address: [item.addr1, item.addr2].filter(Boolean).join(' '),
      latitude: coordinate(item.mapy),
      longitude: coordinate(item.mapx),
      image: item.firstimage,
      image_license: item.cpyrhtDivCd,
      ...(operation === 'detail'
        ? {
            overview: item.overview && plain(item.overview),
            homepage: item.homepage && homepage(item.homepage),
            tel: item.tel,
            images: [item.firstimage, item.firstimage2].filter(Boolean),
          }
        : { distance: coordinate(item.dist) }),
    }),
  );
  if (operation === 'detail')
    return items.length
      ? { ...result, data: { ...items[0], source: service.source } }
      : fail(404, 'not_found');
  return { ...result, data: { ...result.data, items } };
}
