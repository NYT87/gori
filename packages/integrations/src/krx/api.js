// Read-only Korean market data from KRX, served by the Financial Services Commission (금융위원회) APIs on data.go.kr, on the
// workspace's own service key. The key goes only into the request URL, which is never logged or returned. Provider bodies and
// messages are never forwarded: failures become stable error codes.
const API = 'https://apis.data.go.kr/1160100/';
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const STOCKS = 'GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2';
// Each tool's data.go.kr operation, the inputs it filters on (input name -> query parameter) and the inputs it requires.
const TOOLS = {
  'krx.list_tickers': {
    path: 'GetKrxListedInfoService_V2/getItemInfo_V2',
    filters: { ticker: 'likeSrtnCd', name: 'likeItmsNm' },
  },
  'krx.get_stock_prices': {
    path: STOCKS,
    filters: { ticker: 'likeSrtnCd' },
    required: ['ticker'],
  },
  'krx.get_market_prices': {
    path: STOCKS,
    filters: { market: 'mrktCls' },
    required: ['date'],
  },
  'krx.get_index_prices': {
    path: 'GetMarketIndexInfoService_V2/getStockMarketIndex_V2',
    filters: { name: 'idxNm' },
  },
  'krx.get_etf_prices': {
    path: 'GetSecuritiesProductInfoService_V2/getETFPriceInfo_V2',
    filters: { ticker: 'likeSrtnCd', name: 'likeItmsNm' },
  },
};
const MARKETS = { kospi: 'KOSPI', kosdaq: 'KOSDAQ', konex: 'KONEX' };
// KRX short codes are six characters; newer ones mix in letters (for example 0004V0). list_tickers returns them with an
// 'A' prefix (A005930), so that form is accepted too and sent without the prefix.
const isTicker = (value) =>
  typeof value === 'string' && /^A?[0-9A-Z]{6}$/.test(value);
const isName = (value) =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 100;
const isInt = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;
const VALID = {
  ticker: isTicker,
  name: isName,
  market: (value) => Object.hasOwn(MARKETS, value),
};
// Gateway result codes for the daily and per-second call limits (data.go.kr's 오픈API 에러코드).
const RATE_CODES = ['22', '23'];

// A real calendar date as 'YYYY-MM-DD', or false.
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
const compact = (date) => date.replaceAll('-', '');
const nextDay = (date) =>
  compact(
    new Date(Date.parse(`${date}T00:00:00Z`) + 86400e3)
      .toISOString()
      .slice(0, 10),
  );

// Validates a krx tool call's input. Returns data.go.kr query parameters (without the key), or null when invalid.
// `date` is one trading day; `start_date` and `end_date` a range, both inclusive. They do not mix.
export function parseKrxInput(toolId, input) {
  if (!Object.hasOwn(TOOLS, toolId) || !isObject(input)) return null;
  const { filters, required = [] } = TOOLS[toolId];
  const fields = [
    ...Object.keys(filters),
    'date',
    'start_date',
    'end_date',
    'page',
    'page_size',
  ];
  if (Object.keys(input).some((key) => !fields.includes(key))) return null;
  if (required.some((key) => input[key] === undefined)) return null;
  const { date, start_date, end_date, page = 1, page_size = 20 } = input;
  for (const value of [date, start_date, end_date])
    if (value !== undefined && !isDate(value)) return null;
  if (date !== undefined && (start_date ?? end_date) !== undefined) return null;
  if (start_date && end_date && start_date > end_date) return null;
  if (!isInt(page, 1, 99999) || !isInt(page_size, 1, 100)) return null;
  const params = {};
  for (const [key, param] of Object.entries(filters)) {
    if (input[key] === undefined) continue;
    if (!VALID[key](input[key])) return null;
    params[param] =
      key === 'market'
        ? MARKETS[input[key]]
        : key === 'name'
          ? input[key].trim()
          : key === 'ticker'
            ? input[key].slice(-6)
            : input[key];
  }
  if (date !== undefined) params.basDt = compact(date);
  if (start_date !== undefined) params.beginBasDt = compact(start_date);
  // data.go.kr's endBasDt is exclusive ("미만").
  if (end_date !== undefined) params.endBasDt = nextDay(end_date);
  return { ...params, pageNo: page, numOfRows: page_size };
}

// data.go.kr issues the key twice, URL-encoded ("Encoding") and plain ("Decoding"); either is accepted.
function plainKey(key) {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

const failure = (status, error) => ({ status, error, providerAttempts: 1 });
const rateLimited = failure(429, 'provider_rate_limited');
const providerError = failure(502, 'provider_error');

// `params` come from parseKrxInput. Success is resultCode '00' in the JSON body.
export async function runKrx(toolId, params, secrets, fetcher = fetch) {
  const url = new URL(TOOLS[toolId].path, API);
  url.searchParams.set('serviceKey', plainKey(secrets.serviceKey));
  url.searchParams.set('resultType', 'json');
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, String(value));
  let response;
  let text;
  try {
    response = await fetcher(url, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) text = await response.text();
  } catch {
    return failure(502, 'provider_unavailable');
  }
  if (response.status === 429) return rateLimited;
  if (!response.ok) return providerError;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    // shortcut: data.go.kr documents the gateway codes but not their transport; this assumes its XML
    // <returnReasonCode> envelope (the JSON resultCode below is also checked). Upgrade once a live error is captured.
    const code = /<returnReasonCode>\s*(\d+)\s*</.exec(text)?.[1];
    return RATE_CODES.includes(code) ? rateLimited : providerError;
  }
  // shortcut: the published Swagger puts header and body at the top level, but data.go.kr JSON usually wraps them in
  // `response`; not confirmed against a live call, so both are read. Drop one once a real response is captured.
  const root = isObject(body?.response) ? body.response : body;
  const code = root?.header?.resultCode;
  if (code !== '00')
    return RATE_CODES.includes(code) ? rateLimited : providerError;
  const result = isObject(root.body) ? root.body : {};
  // One item may come as an object and no items as an empty string.
  const items = isObject(result.items) ? result.items.item : undefined;
  return {
    status: 200,
    data: {
      total_count: Number(result.totalCount) || 0,
      page: Number(result.pageNo) || params.pageNo,
      page_size: Number(result.numOfRows) || params.numOfRows,
      items: [items ?? []].flat().filter(isObject),
    },
    providerAttempts: 1,
  };
}
