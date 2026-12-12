// Naver Commerce (SmartStore), read tools only: orders and customer inquiries on the seller's own 내스토어 application. Node or
// Docker only: Naver accepts calls from registered fixed IPv4 addresses (Korean ranges recommended), which a Worker cannot have.
import { defineIntegration } from '@gorihq/integration-kit';
import { ORDER_STATUSES, parseInput, run } from './api.js';

const object = (properties, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const dateTime = (description) => ({
  type: 'string',
  description: `${description} ISO 8601 with an offset, e.g. 2026-01-31T09:00:00+09:00.`,
});
const date = (description) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description,
});
const page = {
  type: 'integer',
  minimum: 1,
  default: 1,
  description: 'Page number, from 1.',
};
const answered = {
  type: 'boolean',
  description: 'Only answered (true) or unanswered (false) ones.',
};
const recipient = {
  type: 'boolean',
  default: false,
  description:
    'Include personal data: the orderer and recipient name, phone and address, or the inquirer name. Off by default.',
};
const list = { type: 'array', items: { type: 'object' } };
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
  id: `naver_commerce.${id}`,
  title,
  summary,
  description,
  input: object(properties, required),
  output: { type: 'object', properties: result },
  parse: (value) => parseInput(`naver_commerce.${id}`, value),
  run: ({ input, secrets, fetch, tokens }) =>
    run(`naver_commerce.${id}`, input, secrets, fetch, tokens),
});

export default defineIntegration({
  id: 'naver_commerce',
  contract: 1,
  kind: 'own_key_only',
  name: {
    en: 'Naver Commerce (SmartStore)',
    ko: '네이버 커머스(스마트스토어)',
  },
  description: {
    en: "Orders and inquiries from the seller's own SmartStore through the Naver Commerce API. Read-only: nothing is dispatched, answered or changed.",
    ko: '네이버 커머스API로 판매자 본인의 스마트스토어 주문과 문의를 조회합니다. 조회 전용이며 발주, 발송, 답변은 할 수 없습니다.',
  },
  hint: {
    en: 'Node or Docker only, with a fixed IPv4 address registered as API호출 IP in the Commerce API Center. Create a 내스토어 application there and enable the order and inquiry API groups.',
    ko: 'Node 또는 Docker에서만 쓸 수 있으며, 커머스API센터에서 고정 IPv4 주소를 API호출 IP로 등록해야 합니다. 내스토어 애플리케이션을 만들고 주문, 문의 API 그룹을 사용 설정하세요.',
  },
  credentials: [
    {
      name: 'applicationId',
      label: { en: 'Application ID', ko: '애플리케이션 ID' },
      hint: {
        en: 'Commerce API Center: 내스토어 application, application ID.',
        ko: '커머스API센터: 내스토어 애플리케이션의 애플리케이션 ID.',
      },
    },
    {
      name: 'applicationSecret',
      label: { en: 'Application secret', ko: '애플리케이션 시크릿' },
      hint: {
        en: 'Shown with the application ID; it starts with $2a$.',
        ko: '애플리케이션 ID와 함께 표시되며 $2a$로 시작합니다.',
      },
    },
  ],
  tools: [
    tool(
      'list_orders',
      'Naver Commerce orders',
      'Product orders of a window of at most 24 hours (up to 180 days back): status, claim, product, quantity, amounts and delivery. Personal data only with include_recipient.',
      '조건별 상품 주문 조회 (최대 24시간 구간)',
      {
        from: dateTime('Start of the window.'),
        to: dateTime(
          'End of the window, at most 24 hours after from (default: 24 hours).',
        ),
        statuses: {
          type: 'array',
          items: { type: 'string', enum: ORDER_STATUSES },
          description: 'Only these product order statuses.',
        },
        page,
        page_size: { type: 'integer', minimum: 1, maximum: 300, default: 100 },
        include_recipient: recipient,
      },
      { items: list, pagination: obj },
      ['from'],
    ),
    tool(
      'get_product_orders',
      'Naver Commerce order detail',
      'Detail of up to 300 product orders by id. A read, although Naver takes it as a POST. Personal data only with include_recipient.',
      '상품 주문 상세 내역 조회',
      {
        product_order_ids: {
          type: 'array',
          items: { type: 'string', pattern: '^\\d{1,30}$' },
          minItems: 1,
          maxItems: 300,
        },
        include_recipient: recipient,
      },
      { items: list },
      ['product_order_ids'],
    ),
    tool(
      'list_customer_inquiries',
      'Naver Commerce customer inquiries',
      "Customers' order inquiries (고객 문의, via Naver Pay) in a date range. The inquirer's name only with include_recipient.",
      '고객 문의 조회',
      {
        start_date: date('First day, YYYY-MM-DD (Korea time).'),
        end_date: date('Last day, YYYY-MM-DD (Korea time).'),
        answered,
        page,
        page_size: { type: 'integer', minimum: 10, maximum: 200, default: 20 },
        include_recipient: recipient,
      },
      { items: list, pagination: obj },
      ['start_date', 'end_date'],
    ),
    tool(
      'list_product_qnas',
      'Naver Commerce product Q&As',
      "Shoppers' questions about products (상품 문의) in a date range, with the answers. The writer is only the masked id.",
      '상품 문의 조회',
      {
        start_date: date('First day, YYYY-MM-DD (Korea time).'),
        end_date: date('Last day, YYYY-MM-DD (Korea time).'),
        answered,
        page,
        page_size: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      { items: list, pagination: obj },
      ['start_date', 'end_date'],
    ),
  ],
});
