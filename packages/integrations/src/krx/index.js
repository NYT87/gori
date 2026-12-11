// Korean market data (KOSPI, KOSDAQ, KONEX) from KRX through the Financial Services Commission's APIs on data.go.kr, on the
// workspace's own service key: the data is licensed 공공누리 제4유형 and its terms forbid providing it to third parties, so each
// workspace enters its own key.
import { int, list, object, output, str } from '../schema.js';
import { parseKrxInput, runKrx } from './api.js';

const FRESHNESS =
  'Not real time: a trading day is published after 1 p.m. KST on the next business day (Friday on Monday).';
const ticker = (description) => ({
  type: 'string',
  pattern: '^A?[0-9A-Z]{6}$',
  description,
});
const name = (description) => ({
  type: 'string',
  minLength: 1,
  maxLength: 100,
  description,
});
const period = {
  date: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description:
      'One trading day, YYYY-MM-DD. Not with start_date or end_date.',
  },
  start_date: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'First day, YYYY-MM-DD (inclusive).',
  },
  end_date: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'Last day, YYYY-MM-DD (inclusive).',
  },
  page: {
    type: 'integer',
    minimum: 1,
    maximum: 99999,
    default: 1,
    description: 'Result page.',
  },
  page_size: {
    type: 'integer',
    minimum: 1,
    maximum: 100,
    default: 20,
    description: 'Results per page.',
  },
};
const result = output({
  total_count: int,
  page: int,
  page_size: int,
  items: list,
  source: str,
});
const tool = (id, title, summary, description, properties, required) => ({
  access: 'read',
  id: `krx.${id}`,
  title,
  summary: `${summary} ${FRESHNESS}`,
  description,
  input: object({ ...properties, ...period }, required),
  output: result,
  parse: (value) => parseKrxInput(`krx.${id}`, value),
  run: ({ input: params, secrets, fetch }) =>
    runKrx(`krx.${id}`, params, secrets, fetch),
});

export default {
  id: 'krx',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'KRX market data', ko: 'KRX 시세' },
  description: {
    en: 'Daily prices of stocks, indices and ETFs listed on the Korea Exchange (KOSPI, KOSDAQ, KONEX), from the Financial Services Commission on data.go.kr. Source: 금융위원회, 한국거래소.',
    ko: '한국거래소(유가증권·코스닥·코넥스) 상장 주식, 지수, ETF의 일별 시세를 공공데이터포털의 금융위원회 API로 조회합니다. 출처: 금융위원회, 한국거래소.',
  },
  hint: {
    en: 'The data is licensed KOGL Type 4 (non-commercial) and may not be provided to third parties, so each workspace enters its own data.go.kr key on the KRX page of its Integrations tab.',
    ko: '공공누리 제4유형(상업적 이용금지) 데이터이며 제3자 제공이 금지되므로, 각 워크스페이스가 연동 탭의 KRX 페이지에서 자체 공공데이터포털 키를 입력합니다.',
  },
  credentials: [
    {
      name: 'serviceKey',
      label: { en: 'data.go.kr service key', ko: '공공데이터포털 인증키' },
      hint: {
        en: 'On data.go.kr, apply for 금융위원회_주식시세정보 (15094808), _지수시세정보 (15094807), _증권상품시세정보 (15094806) and _KRX상장종목정보 (15094775), then copy the general service key (Decoding or Encoding).',
        ko: '공공데이터포털(data.go.kr)에서 금융위원회_주식시세정보(15094808), 지수시세정보(15094807), 증권상품시세정보(15094806), KRX상장종목정보(15094775)를 활용신청한 뒤 일반 인증키(Decoding 또는 Encoding)를 복사하세요.',
      },
    },
  ],
  tools: [
    tool(
      'list_tickers',
      'KRX listed securities',
      'Securities listed on KOSPI, KOSDAQ and KONEX, with short code (srtnCd), ISIN, market and company, by trading day. Search by name or ticker; without a date every day matches, so pass one.',
      'KRX 상장종목정보',
      {
        ticker: ticker(
          'Six-character short code (단축코드), e.g. 005930; the A005930 form list_tickers returns also works.',
        ),
        name: name('Part of the security name (종목명), e.g. 삼성.'),
      },
    ),
    tool(
      'get_stock_prices',
      'KRX daily stock prices',
      "One stock's daily open, high, low, close, change, volume, trading value and market cap over a date range.",
      '주식 일별 시세 (종목)',
      {
        ticker: ticker(
          'Six-character short code (단축코드), e.g. 005930; the A005930 form list_tickers returns also works.',
        ),
      },
      ['ticker'],
    ),
    tool(
      'get_market_prices',
      'KRX prices on a date',
      "Every listed stock's daily prices on one trading day, optionally for one market; page through the results.",
      '주식 일별 시세 (전 종목)',
      {
        market: {
          type: 'string',
          enum: ['kospi', 'kosdaq', 'konex'],
          description: 'Market: kospi 유가증권, kosdaq 코스닥, konex 코넥스.',
        },
      },
      ['date'],
    ),
    tool(
      'get_index_prices',
      'KRX index prices',
      'Daily open, high, low, close and change of KRX stock indices (KOSPI, KOSDAQ, KRX series). Data from 2020.',
      '주가지수 시세',
      { name: name('Exact index name (지수명), e.g. 코스피 or 코스닥.') },
    ),
    tool(
      'get_etf_prices',
      'KRX ETF prices',
      'Daily prices of ETFs listed on the Korea Exchange, with NAV, net assets and the underlying index.',
      'ETF 시세',
      {
        ticker: ticker('Six-character short code (단축코드), e.g. 069500.'),
        name: name('Part of the ETF name (종목명), e.g. KODEX.'),
      },
    ),
  ],
};
