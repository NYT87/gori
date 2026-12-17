// Coupang (Wing), read tools only: orders, products and inquiries on the seller's own Open API key. Node or Docker only:
// Coupang accepts calls from the IP addresses the seller registers in Wing (up to 10), which a Worker cannot have.
import { defineIntegration } from '@gorihq/integration-kit';
import {
  ANSWERED_TYPES,
  COUNSELING_STATUSES,
  ORDER_STATUSES,
  PRODUCT_STATUSES,
  parseInput,
  run,
} from './api.js';

const object = (properties, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const date = (description) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: `${description} YYYY-MM-DD (Korea time).`,
});
const nextToken = {
  type: 'string',
  description: "The previous page's next_token, to get the next page.",
};
const pageNum = {
  type: 'integer',
  minimum: 1,
  default: 1,
  description: 'Page number, from 1.',
};
const list = { type: 'array', items: { type: 'object' } };
const obj = { type: 'object' };

const tool = (id, title, summary, description, properties, required) => ({
  access: 'read',
  id: `coupang.${id}`,
  title,
  summary,
  description,
  input: object(properties, required),
  output: {
    type: 'object',
    properties:
      id === 'get_order' ? { items: list } : { items: list, pagination: obj },
  },
  parse: (value) => parseInput(`coupang.${id}`, value),
  run: ({ input, secrets, fetch }) =>
    run(`coupang.${id}`, input, secrets, fetch),
});

export default defineIntegration({
  id: 'coupang',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Coupang (Wing)', ko: '쿠팡(Wing)' },
  description: {
    en: "Orders, products and customer inquiries from the seller's own Coupang store through the Wing Open API. Read-only: nothing is dispatched, answered or changed, and no buyer names, phones or addresses are returned.",
    ko: '쿠팡 Wing Open API로 판매자 본인의 주문, 상품, 고객 문의를 조회합니다. 조회 전용이며 구매자 이름, 전화번호, 주소는 반환하지 않습니다.',
  },
  hint: {
    en: 'Node or Docker only, with a fixed outbound IP address registered in Wing (자체개발, up to 10 IPs). Issue the key under 판매자정보 > 추가판매정보 > OPEN API 키 발급. It expires after 180 days.',
    ko: 'Node 또는 Docker에서만 쓸 수 있으며, 고정 아웃바운드 IP를 Wing에 등록해야 합니다(자체개발, 최대 10개). 판매자정보 > 추가판매정보 > OPEN API 키 발급에서 키를 발급하세요. 키는 180일 후 만료됩니다.',
  },
  credentials: [
    {
      name: 'accessKey',
      label: { en: 'Access key', ko: 'Access Key' },
      hint: {
        en: 'Wing: OPEN API 키 발급, the access key.',
        ko: 'Wing: OPEN API 키 발급의 Access Key.',
      },
    },
    {
      name: 'secretKey',
      label: { en: 'Secret key', ko: 'Secret Key' },
      hint: {
        en: 'Shown with the access key.',
        ko: 'Access Key와 함께 표시됩니다.',
      },
    },
    {
      name: 'vendorId',
      label: { en: 'Vendor ID', ko: '업체코드' },
      hint: {
        en: 'Your 업체코드, for example A00012345.',
        ko: '업체코드, 예: A00012345.',
      },
    },
  ],
  tools: [
    tool(
      'list_orders',
      'Coupang orders',
      'Order sheets of a created-at window of at most 31 days, by status: ids, dates, status, shipping, delivery company, invoice number and items. No buyer or recipient data.',
      '발주서 목록 조회 (일 단위 페이징)',
      {
        created_from: date('First day.'),
        created_to: date('Last day, at most 31 days after created_from.'),
        status: {
          type: 'string',
          enum: ORDER_STATUSES,
          description: 'Order status.',
        },
        max_per_page: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 50,
        },
        next_token: nextToken,
      },
      ['created_from', 'created_to', 'status'],
    ),
    tool(
      'get_order',
      'Coupang order detail',
      'One order sheet by shipmentBoxId. No buyer or recipient data.',
      '발주서 단건 조회 (shipmentBoxId)',
      {
        shipment_box_id: {
          type: 'string',
          pattern: '^\\d{1,20}$',
          description: 'The shipmentBoxId of the order.',
        },
      },
      ['shipment_box_id'],
    ),
    tool(
      'list_products',
      'Coupang products',
      'Seller products, newest page by page: ids, name, status, brand, category and dates.',
      '상품 목록 페이징 조회',
      {
        status: {
          type: 'string',
          enum: PRODUCT_STATUSES,
          description: 'Only products in this status.',
        },
        seller_product_name: {
          type: 'string',
          minLength: 1,
          maxLength: 20,
          description: 'Only products with this name.',
        },
        max_per_page: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 100,
        },
        next_token: nextToken,
      },
      [],
    ),
    tool(
      'list_inquiries',
      'Coupang product inquiries',
      "Shoppers' questions about products (상품 문의) in a window of at most 7 days, with the answers. No buyer phone or email.",
      '상품별 고객문의 조회',
      {
        start_date: date('First day.'),
        end_date: date('Last day, at most 7 days after start_date.'),
        answered_type: {
          type: 'string',
          enum: ANSWERED_TYPES,
          default: 'ALL',
        },
        page_size: { type: 'integer', minimum: 1, maximum: 50, default: 50 },
        page_num: pageNum,
      },
      ['start_date', 'end_date'],
    ),
    tool(
      'list_call_center_inquiries',
      'Coupang call center inquiries',
      'Inquiries to the Coupang call center about the seller (쿠팡 고객센터 문의) in a window of at most 7 days. No buyer phone or email.',
      '쿠팡 고객센터 문의 조회',
      {
        start_date: date('First day.'),
        end_date: date('Last day, at most 7 days after start_date.'),
        partner_counseling_status: {
          type: 'string',
          enum: COUNSELING_STATUSES,
          default: 'NONE',
          description:
            'Only inquiries in this counseling status. NONE, the default, means all of them.',
        },
        page_size: { type: 'integer', minimum: 1, maximum: 30, default: 30 },
        page_num: pageNum,
      },
      ['start_date', 'end_date'],
    ),
  ],
});
