// Read-only 한국투자증권 (KIS) Open API tools on the workspace's own app key, secret and account. Provider bodies and messages
// are never forwarded: failures become stable error codes. Paths, tr_ids and parameters follow KIS's official samples
// (github.com/koreainvestment/open-trading-api, examples_llm/domestic_stock).
const HOSTS = {
  real: 'https://openapi.koreainvestment.com:9443',
  paper: 'https://openapivts.koreainvestment.com:29443',
};
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (status, error) => ({ status, error, providerAttempts: 1 });
const isTicker = (value) =>
  typeof value === 'string' && /^[0-9A-Z]{6}$/.test(value);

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
const threeMonthsAgoInKorea = () => {
  const date = new Date(Date.now() + 9 * 3600e3);
  date.setUTCMonth(date.getUTCMonth() - 3);
  return date.toISOString().slice(0, 10);
};

// tr_id of the real account; a paper account's starts with V instead of T or C (the official kis_auth.py does the same).
const trId = (tr, mode) =>
  mode === 'paper' && 'TC'.includes(tr[0]) ? `V${tr.slice(1)}` : tr;
const QUOTES = '/uapi/domestic-stock/v1/quotations/';
const TRADING = '/uapi/domestic-stock/v1/trading/';
const PERIODS = { day: 'D', week: 'W', month: 'M' };
const SIDES = { all: '00', sell: '01', buy: '02' };
const STATUSES = { all: '00', filled: '01', unfilled: '02' };
const FIELDS = {
  'kis.get_price': ['ticker'],
  'kis.get_daily_prices': ['ticker', 'period', 'adjusted'],
  'kis.get_balance': [],
  'kis.get_buying_power': ['ticker', 'price'],
  'kis.list_orders': ['start_date', 'end_date', 'side', 'status', 'ticker'],
};

// Validates a kis tool call's input and fills its defaults. Returns the input, or null when invalid.
export function parseKisInput(toolId, input) {
  if (!Object.hasOwn(FIELDS, toolId) || !isObject(input)) return null;
  if (Object.keys(input).some((key) => !FIELDS[toolId].includes(key)))
    return null;
  const { ticker, period = 'day', adjusted = true, price } = input;
  const needsTicker = [
    'kis.get_price',
    'kis.get_daily_prices',
    'kis.get_buying_power',
  ];
  if (needsTicker.includes(toolId) && !isTicker(ticker)) return null;
  if (toolId === 'kis.get_daily_prices')
    return Object.hasOwn(PERIODS, period) && typeof adjusted === 'boolean'
      ? { ticker, period, adjusted }
      : null;
  if (toolId === 'kis.get_buying_power')
    return price === undefined ||
      (Number.isInteger(price) && price >= 1 && price <= 1e9)
      ? { ticker, ...(price === undefined ? {} : { price }) }
      : null;
  if (toolId === 'kis.list_orders') {
    const { start_date, end_date, side = 'all', status = 'all' } = input;
    return isDate(start_date) &&
      isDate(end_date) &&
      start_date <= end_date &&
      Object.hasOwn(SIDES, side) &&
      Object.hasOwn(STATUSES, status) &&
      (ticker === undefined || isTicker(ticker))
      ? { start_date, end_date, side, status, ...(ticker ? { ticker } : {}) }
      : null;
  }
  return toolId === 'kis.get_price' ? { ticker } : {};
}

const compact = (date) => date.replaceAll('-', '');
// Each tool's path, tr_id (real account) and query; `shape` picks what the tool returns from KIS's body.
const TOOLS = {
  'kis.get_price': {
    path: `${QUOTES}inquire-price`,
    tr: () => 'FHKST01010100',
    query: ({ ticker }) => ({
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: ticker,
    }),
    shape: (body) => ({ price: body.output }),
  },
  'kis.get_daily_prices': {
    path: `${QUOTES}inquire-daily-price`,
    tr: () => 'FHKST01010400',
    query: ({ ticker, period, adjusted }) => ({
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: ticker,
      FID_PERIOD_DIV_CODE: PERIODS[period],
      FID_ORG_ADJ_PRC: adjusted ? '1' : '0',
    }),
    shape: (body) => ({ items: body.output }),
  },
  'kis.get_balance': {
    path: `${TRADING}inquire-balance`,
    tr: () => 'TTTC8434R',
    query: (_, account) => ({
      ...account,
      AFHR_FLPR_YN: 'N',
      OFL_YN: '',
      INQR_DVSN: '02', // by stock
      UNPR_DVSN: '01',
      FUND_STTL_ICLD_YN: 'N',
      FNCG_AMT_AUTO_RDPT_YN: 'N',
      PRCS_DVSN: '00', // include the previous day's trades
      CTX_AREA_FK100: '',
      CTX_AREA_NK100: '',
    }),
    shape: (body) => ({ holdings: body.output1, summary: body.output2 }),
  },
  'kis.get_buying_power': {
    path: `${TRADING}inquire-psbl-order`,
    tr: () => 'TTTC8908R',
    // Market order (01) when no price: KIS says only that one applies the stock's margin rate to the quantity.
    query: ({ ticker, price }, account) => ({
      ...account,
      PDNO: ticker,
      ORD_UNPR: price === undefined ? '' : String(price),
      ORD_DVSN: price === undefined ? '01' : '00',
      CMA_EVLU_AMT_ICLD_YN: 'N',
      OVRS_ICLD_YN: 'N',
    }),
    shape: (body) => ({ buying_power: body.output }),
  },
  'kis.list_orders': {
    path: `${TRADING}inquire-daily-ccld`,
    // shortcut: orders from over three months back use KIS's separate tr_id (CTSC9215R); the cutoff is read as three calendar
    // months before today (KST), unconfirmed at the boundary. Raise a tool option if it matters.
    tr: ({ start_date }) =>
      start_date < threeMonthsAgoInKorea() ? 'CTSC9215R' : 'TTTC0081R',
    query: ({ start_date, end_date, side, status, ticker }, account) => ({
      ...account,
      INQR_STRT_DT: compact(start_date),
      INQR_END_DT: compact(end_date),
      SLL_BUY_DVSN_CD: SIDES[side],
      PDNO: ticker ?? '',
      CCLD_DVSN: STATUSES[status],
      INQR_DVSN: '00', // newest first
      INQR_DVSN_3: '00',
      ORD_GNO_BRNO: '',
      ODNO: '',
      INQR_DVSN_1: '',
      CTX_AREA_FK100: '',
      CTX_AREA_NK100: '',
      // shortcut: 'KRX' leaves NXT and SOR orders out; 'ALL' should include them but is untested without a live key.
      EXCG_ID_DVSN_CD: 'KRX',
    }),
    shape: (body) => ({ items: body.output1, summary: body.output2 }),
  },
};

// Access tokens last about 24 hours, but KIS lets one key issue a new token only about once a minute (and notifies the owner of
// each issue). An integration has no storage, so tokens are kept in this module's memory, one per app key, and a call that
// finds none shares the request already in flight. shortcut: per process (per isolate on Workers, which may be recycled), so
// several processes can still hit KIS's issue limit (a 429 provider_rate_limited, retried later); move to a core-provided
// encrypted token cache if that bites.
const tokens = new Map(); // cacheKey -> Promise<{ token, expires }>
const MAX_TOKENS = 10000; // an entry is a few hundred bytes

async function issueToken(host, secrets, fetcher) {
  let response;
  try {
    response = await fetcher(new URL('/oauth2/tokenP', host), {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        appkey: secrets.appKey,
        appsecret: secrets.appSecret,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json().catch(() => null);
    // shortcut: EGW00133 is the issue-limit code as remembered from KIS's error list, not seen on a live key.
    if (response.status === 429 || body?.error_code === 'EGW00133')
      throw fail(429, 'provider_rate_limited');
    if (!response.ok || typeof body?.access_token !== 'string')
      throw fail(502, 'provider_error');
    const seconds = Number.isFinite(body.expires_in) ? body.expires_in : 3600;
    return {
      token: body.access_token,
      expires: Date.now() + seconds * 1000 - 60000,
    };
  } catch (error) {
    throw error?.error ? error : fail(502, 'provider_unavailable');
  }
}

// The cache key is a SHA-256 of the unambiguously encoded triple, so no raw secret is a Map key and ("a|b", "c") never meets
// ("a", "b|c").
async function cacheKey(host, secrets) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([host, secrets.appKey, secrets.appSecret]),
  );
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// `refused` is the token KIS just refused, if any: an entry holding another token is already its replacement and is reused,
// so of several calls refused together only the first issues a new token.
async function tokenFor(host, secrets, fetcher, refused) {
  const key = await cacheKey(host, secrets);
  for (;;) {
    const entry = tokens.get(key);
    if (entry) {
      const value = await entry; // a failed issue rejects every call waiting on it
      if (value.expires > Date.now() && value.token !== refused)
        return value.token;
      if (tokens.get(key) !== entry) continue; // replaced while waiting
    }
    // Over the cap, drop the oldest entry only.
    if (!entry && tokens.size >= MAX_TOKENS)
      tokens.delete(tokens.keys().next().value);
    const pending = issueToken(host, secrets, fetcher);
    tokens.set(key, pending);
    pending.catch(() => tokens.get(key) === pending && tokens.delete(key));
    return (await pending).token;
  }
}

// KIS reports a refused or expired token by msg_cd (EGW00121 invalid, EGW00123 expired), and its per-second limit as EGW00201.
// shortcut: these codes come from KIS's samples and error list, not a live key; the HTTP status is not relied on.
const TOKEN_REFUSED = ['EGW00121', 'EGW00123'];

async function call(tool, input, secrets, host, fetcher, refused) {
  let token;
  try {
    token = await tokenFor(host, secrets, fetcher, refused);
  } catch (error) {
    return error;
  }
  const account = {
    CANO: secrets.accountNumber,
    ACNT_PRDT_CD: secrets.productCode,
  };
  const url = new URL(tool.path, host);
  for (const [name, value] of Object.entries(tool.query(input, account)))
    url.searchParams.set(name, value);
  try {
    const response = await fetcher(url, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        authorization: `Bearer ${token}`,
        appkey: secrets.appKey,
        appsecret: secrets.appSecret,
        tr_id: trId(tool.tr(input), secrets.mode),
        custtype: 'P',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json().catch(() => null);
    if (refused === undefined && TOKEN_REFUSED.includes(body?.msg_cd))
      return call(tool, input, secrets, host, fetcher, token);
    if (response.status === 429 || body?.msg_cd === 'EGW00201')
      return fail(429, 'provider_rate_limited');
    if (!response.ok || !isObject(body) || body.rt_cd !== '0')
      return fail(502, 'provider_error');
    return { status: 200, data: tool.shape(body), providerAttempts: 1 };
  } catch {
    return fail(502, 'provider_unavailable');
  }
}

// `input` comes from parseKisInput. A key whose account fields or mode are malformed is as good as not configured.
export async function runKis(toolId, input, secrets, fetcher = fetch) {
  const { appKey, appSecret, accountNumber, productCode } = secrets;
  const normalized =
    typeof secrets.mode === 'string' ? secrets.mode.trim().toLowerCase() : '';
  if (
    !appKey ||
    !appSecret ||
    !/^\d{8}$/.test(accountNumber) ||
    !/^\d{2}$/.test(productCode) ||
    !Object.hasOwn(HOSTS, normalized)
  )
    return { ...fail(503, 'provider_not_configured'), providerAttempts: 0 };
  // Counts the requests this call makes itself (a token issue, the call, a retry); a token shared from another call's issue is not its own.
  let providerAttempts = 0;
  const counted = (...args) => {
    providerAttempts += 1;
    return fetcher(...args);
  };
  const result = await call(
    TOOLS[toolId],
    input,
    { ...secrets, mode: normalized },
    HOSTS[normalized],
    counted,
    undefined,
  );
  return { ...result, providerAttempts };
}
