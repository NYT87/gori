// 한국투자증권 (KIS) Open API, read tools only: quotes and the workspace's own account (balance, buying power, orders). Runs on
// the workspace's own app key and account, so each workspace enters its own. Order tools are not offered yet.
import { list, object, output } from '../schema.js';
import { parseKisInput, runKis } from './api.js';

const ticker = {
  type: 'string',
  pattern: '^[0-9A-Z]{6}$',
  description: 'Six-character short code (종목코드), e.g. 005930.',
};
const date = (description) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description,
});
const obj = { type: 'object' };
const tool = (
  id,
  title,
  summary,
  description,
  properties,
  result,
  required,
) => ({
  access: 'read',
  id: `kis.${id}`,
  title,
  summary,
  description,
  input: object(properties, required),
  output: output(result),
  parse: (value) => parseKisInput(`kis.${id}`, value),
  run: ({ input, secrets, fetch, tokens }) =>
    runKis(`kis.${id}`, input, secrets, fetch, tokens),
});

export default {
  id: 'kis',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Korea Investment & Securities', ko: '한국투자증권' },
  description: {
    en: "Quotes and account reads (balance, buying power, order history) from the Korea Investment & Securities Open API (KIS), on the workspace's own app key and account. Read-only: no orders can be placed.",
    ko: '한국투자증권 Open API(KIS)로 국내 주식 시세와 계좌(잔고, 매수가능, 주문체결내역)를 워크스페이스 자체 앱키와 계좌로 조회합니다. 조회 전용이며 주문은 낼 수 없습니다.',
  },
  hint: {
    en: 'Issue an app key and secret on the KIS Developers portal (apiportal.koreainvestment.com). Real and paper-trading accounts have separate keys: choose the mode that matches. Account number is the first 8 digits (CANO), product code the last 2 (usually 01).',
    ko: '한국투자증권 KIS Developers(apiportal.koreainvestment.com)에서 앱키와 시크릿을 발급하세요. 실전투자와 모의투자는 키가 따로이니 맞는 모드를 고르세요. 계좌번호는 앞 8자리(CANO), 상품코드는 뒤 2자리(보통 01)입니다.',
  },
  credentials: [
    {
      name: 'appKey',
      label: { en: 'App key', ko: '앱키' },
      hint: {
        en: 'KIS Developers: My page, API services, app key.',
        ko: 'KIS Developers: 마이페이지, 서비스 신청, 앱키.',
      },
    },
    {
      name: 'appSecret',
      label: { en: 'App secret', ko: '앱시크릿' },
      hint: {
        en: 'Shown with the app key.',
        ko: '앱키와 함께 표시됩니다.',
      },
    },
    {
      name: 'accountNumber',
      label: { en: 'Account number (8 digits)', ko: '계좌번호 앞 8자리' },
      hint: {
        en: 'The first 8 digits of the account number (CANO), digits only.',
        ko: '계좌번호의 앞 8자리(CANO), 숫자만 입력하세요.',
      },
    },
    {
      name: 'productCode',
      label: { en: 'Product code (2 digits)', ko: '계좌상품코드 뒤 2자리' },
      hint: {
        en: 'The last 2 digits of the account number (ACNT_PRDT_CD), usually 01.',
        ko: '계좌번호의 뒤 2자리(ACNT_PRDT_CD), 보통 01입니다.',
      },
    },
    {
      name: 'mode',
      label: { en: 'Mode', ko: '모드' },
      hint: {
        en: 'real for a real account, paper for paper trading (모의투자).',
        ko: '실전투자는 real, 모의투자는 paper를 입력하세요.',
      },
    },
  ],
  tools: [
    tool(
      'get_price',
      'KIS current price',
      "A domestic stock's current price, change, volume, 52-week range and valuation ratios.",
      '주식현재가 시세',
      { ticker },
      { price: obj },
      ['ticker'],
    ),
    tool(
      'get_daily_prices',
      'KIS daily prices',
      "A domestic stock's last 30 daily, weekly or monthly open, high, low, close and volume.",
      '주식현재가 일자별',
      {
        ticker,
        period: {
          type: 'string',
          enum: ['day', 'week', 'month'],
          default: 'day',
          description: 'Bar size: the last 30 days, weeks or months.',
        },
        adjusted: {
          type: 'boolean',
          default: true,
          description: 'Adjust past prices for splits and mergers (수정주가).',
        },
      },
      { items: list },
      ['ticker'],
    ),
    tool(
      'get_balance',
      'KIS account balance',
      "The account's holdings with purchase and evaluation amounts, and its cash and total evaluation summary (first page only: up to 50 holdings on a real account, 20 on paper).",
      '주식잔고조회 (첫 페이지만: 실전 최대 50종목, 모의 20종목)',
      {},
      { holdings: list, summary: list },
    ),
    tool(
      'get_buying_power',
      'KIS buying power',
      'How much of a stock the account can buy: orderable cash and quantity, at a limit price or, without one, at market.',
      '매수가능조회',
      {
        ticker,
        price: {
          type: 'integer',
          minimum: 1,
          maximum: 1000000000,
          description:
            "Limit price per share in won. Omit for a market order, which applies the stock's margin rate.",
        },
      },
      { buying_power: obj },
      ['ticker'],
    ),
    tool(
      'list_orders',
      'KIS order history',
      "The account's orders and fills between two dates (KRX orders only; first page only: 100 on a real account, 15 on paper).",
      '주식일별주문체결조회 (KRX 주문만, 첫 페이지만: 실전 100건, 모의 15건)',
      {
        start_date: date('First day, YYYY-MM-DD.'),
        end_date: date('Last day, YYYY-MM-DD.'),
        side: {
          type: 'string',
          enum: ['all', 'sell', 'buy'],
          default: 'all',
          description: 'Sells, buys or both.',
        },
        status: {
          type: 'string',
          enum: ['all', 'filled', 'unfilled'],
          default: 'all',
          description: 'Filled, unfilled or both.',
        },
        ticker,
      },
      { items: list, summary: obj },
      ['start_date', 'end_date'],
    ),
  ],
};
