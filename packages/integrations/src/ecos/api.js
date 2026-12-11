// Read-only Korean economic statistics from the Bank of Korea's ECOS Open API (한국은행 경제통계시스템), on the workspace's own
// key. The key goes only into the request URL path, which is never logged or returned. Provider bodies and messages are never
// forwarded: failures become stable error codes.
import { readCappedText } from '../read.js';

const BASE = 'https://ecos.bok.or.kr/api/';
const MAX_REPLY_BYTES = 5_000_000;
const SOURCE = '한국은행 경제통계시스템 (ECOS)';
const fail = (status, error) => ({ status, error, providerAttempts: 1 });
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isInt = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;

// shortcut: table and item codes are assumed to be letters, digits and underscores (722Y001, 0101000, 0000000620); widen if
// a real code turns out to differ.
const isCode = (value) =>
  typeof value === 'string' && /^[0-9A-Za-z_*]{1,30}$/.test(value);
// The date format ECOS requires per frequency; any other format answers ERROR-101 (checked against the live API).
const DATE = {
  A: /^\d{4}$/,
  Q: /^\d{4}Q[1-4]$/,
  M: /^(\d{4})(0[1-9]|1[0-2])$/,
  D: /^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/,
};
// A real calendar day for a YYYYMMDD string that passed the format (rejects 20230229 and 20230231).
const isDay = (value) => {
  const [year, month, day] = [
    value.slice(0, 4),
    value.slice(4, 6),
    value.slice(6),
  ].map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
};
// Each tool's ECOS service, the inputs it takes besides page and page_size, and those it requires.
const TOOLS = {
  'ecos.list_key_statistics': { service: 'KeyStatisticList', fields: [] },
  'ecos.search_tables': {
    service: 'StatisticTableList',
    fields: ['query'],
    required: ['query'],
  },
  'ecos.list_items': {
    service: 'StatisticItemList',
    fields: ['table'],
    required: ['table'],
  },
  'ecos.get_series': {
    service: 'StatisticSearch',
    fields: ['table', 'frequency', 'start', 'end', 'items'],
    required: ['table', 'frequency', 'start', 'end'],
  },
};

// Validates an ecos tool call's input. Returns { service, query?, items?, ... } for runEcos, or null when invalid.
export function parseEcosInput(toolId, input) {
  if (!Object.hasOwn(TOOLS, toolId) || !isObject(input)) return null;
  const { service, fields, required = [] } = TOOLS[toolId];
  if (
    Object.keys(input).some(
      (key) => ![...fields, 'page', 'page_size'].includes(key),
    )
  )
    return null;
  if (required.some((key) => input[key] === undefined)) return null;
  const { page = 1, page_size = 100 } = input;
  // The last row asked for (page * page_size) stays within 100000, the most ECOS returns per call.
  if (!isInt(page, 1, 100000) || !isInt(page_size, 1, 1000)) return null;
  if (page * page_size > 100000) return null;
  const parsed = { service, page, page_size, path: [] };
  if (input.table !== undefined) {
    if (!isCode(input.table)) return null;
    parsed.path.push(input.table);
  }
  if (toolId === 'ecos.search_tables') {
    if (typeof input.query !== 'string' || !input.query.trim()) return null;
    if (input.query.length > 100) return null;
    parsed.query = input.query.trim().toLowerCase();
  }
  if (toolId === 'ecos.get_series') {
    const { frequency, start, end, items = [] } = input;
    if (typeof frequency !== 'string' || !Object.hasOwn(DATE, frequency))
      return null;
    if (
      ![start, end].every(
        (d) => typeof d === 'string' && DATE[frequency].test(d),
      )
    )
      return null;
    if (frequency === 'D' && !(isDay(start) && isDay(end))) return null;
    // The formats sort the same as the dates they stand for.
    if (start > end) return null;
    if (!Array.isArray(items) || items.length > 4 || !items.every(isCode))
      return null;
    parsed.path.push(frequency, start, end, ...items);
  }
  return parsed;
}

// ECOS result codes (RESULT.CODE), also sent with HTTP 200. Confirmed against the live API: INFO-100 invalid key, INFO-200 no data,
// ERROR-100 missing value, ERROR-101 date format does not match the frequency, ERROR-301 bad row count.
// shortcut: ERROR-602 (too many calls) is known from third-party clients, not from the API pages; every other code is a provider error.
const RATE_LIMITED = ['ERROR-602'];
const KEY_INVALID = ['INFO-100'];

async function call(parsed, key, start, end, fetcher) {
  const segments = [
    parsed.service,
    key,
    'json',
    'kr',
    start,
    end,
    ...parsed.path,
  ];
  let text;
  try {
    const response = await fetcher(
      new URL(segments.map(encodeURIComponent).join('/'), BASE),
      { redirect: 'error', signal: AbortSignal.timeout(10000) },
    );
    if (response.status === 429) return fail(429, 'provider_rate_limited');
    if (!response.ok) return fail(502, 'provider_error');
    text = await readCappedText(response, MAX_REPLY_BYTES);
    if (text === null) return fail(502, 'provider_error');
  } catch {
    return fail(502, 'provider_unavailable');
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return fail(502, 'provider_error');
  }
  const service = isObject(value) ? value[parsed.service] : undefined;
  const result = isObject(value?.RESULT) ? value.RESULT : service?.RESULT;
  const code = result?.CODE;
  if (typeof code === 'string' && code !== 'INFO-000') {
    if (code === 'INFO-200') return { total: 0, rows: [] };
    if (KEY_INVALID.includes(code)) return fail(403, 'provider_key_invalid');
    return RATE_LIMITED.includes(code)
      ? fail(429, 'provider_rate_limited')
      : fail(502, 'provider_error');
  }
  if (!isObject(service) || !Array.isArray(service.row))
    return fail(502, 'provider_error');
  if (!service.row.every(isObject)) return fail(502, 'provider_error');
  const total = service.list_total_count;
  return {
    total: Number.isInteger(total) ? total : service.row.length,
    rows: service.row,
  };
}

// shortcut: search_tables asks for rows 1 to 100000 in one call, which the sample key refuses (ERROR-301, 10 rows at most) and a
// real key is assumed to accept (844 tables today); page the list instead if a real key refuses it.
// `parsed` comes from parseEcosInput. search_tables has no server-side search, so it reads the whole table list (one call) and
// filters and pages it here.
export async function runEcos(parsed, secrets, fetcher = fetch) {
  const key = secrets.apiKey;
  // The key is a path segment: reject anything that could change the path (a dot segment) before it is sent.
  if (typeof key !== 'string' || !/^[\w-]{1,100}$/.test(key))
    return { status: 403, error: 'provider_key_invalid', providerAttempts: 0 };
  const { page, page_size } = parsed;
  const local = parsed.query !== undefined;
  const got = await call(
    parsed,
    key,
    local ? 1 : (page - 1) * page_size + 1,
    local ? 100000 : page * page_size,
    fetcher,
  );
  if (got.error) return got;
  let { total, rows } = got;
  if (local) {
    // SRCH_YN 'Y' marks tables with data; the others are group headings.
    rows = rows.filter(
      (row) =>
        row.SRCH_YN === 'Y' &&
        String(row.STAT_NAME).toLowerCase().includes(parsed.query),
    );
    total = rows.length;
    rows = rows.slice((page - 1) * page_size, page * page_size);
  }
  return {
    status: 200,
    data: { total_count: total, page, page_size, items: rows, source: SOURCE },
    providerAttempts: 1,
  };
}
