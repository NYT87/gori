// Read-only Korean market data from KRX, served by the Financial Services Commission (금융위원회) APIs on data.go.kr, on the
// workspace's own service key. The key goes only into the request URL, which is never logged or returned. Provider bodies and
// messages are never forwarded: failures become stable error codes.
import { request } from '../datagokr/api.js';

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

const SOURCE = '금융위원회, 한국거래소 (data.go.kr)';

// `params` come from parseKrxInput.
export const runKrx = (toolId, params, secrets, fetcher = fetch) =>
  request(
    { path: `1160100/${TOOLS[toolId].path}`, source: SOURCE, json: true },
    params,
    secrets,
    fetcher,
  );
