// Cafe24 shop orders and products (reads), on a connected shop (#72). Cafe24's authorize, token and API hosts are per mall
// (https://{mall_id}.cafe24api.com), so the connection is made with a `shop` (the mall id) and the connection's account is that mall.
import { connected, int, nullable, object, output, str } from '../schema.js';
import { MALL_ID, parseCafe24Input, runCafe24 } from './api.js';

const tool = (fields, properties, required, out) => ({
  ...fields,
  access: 'read',
  input: object(properties, required),
  output: out,
  ...connected(fields.id, parseCafe24Input, runCafe24),
});
const date = (description) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description,
});
const page = {
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: 100,
    description: 'Default 20.',
  },
  offset: {
    type: 'integer',
    minimum: 0,
    maximum: 8000,
    description: 'Default 0.',
  },
};
const list = { type: 'array', items: { type: 'object' } };

export default {
  id: 'cafe24',
  contract: 1,
  kind: 'oauth',
  name: { en: 'Cafe24', ko: '카페24' },
  description: {
    en: "Read orders and products of the Cafe24 shops people connect. Buyer names, phone numbers and addresses are never returned. Each shop is its own connection, made with the shop's Cafe24 mall ID.",
    ko: '연결한 카페24 쇼핑몰의 주문과 상품을 조회합니다. 구매자 이름·전화번호·주소는 반환하지 않습니다. 쇼핑몰마다 연결이 따로 있으며, 연결할 때 카페24 쇼핑몰 ID(mall ID)를 입력합니다.',
  },
  oauth: {
    title: 'Cafe24',
    hint: {
      en: "Register the app in the Cafe24 Developers center with Gori's redirect URI, and select the order and product read permissions.",
      ko: '카페24 개발자센터에서 앱을 등록하고 Gori 리디렉션 URI를 입력한 뒤, 주문·상품 조회 권한을 선택하세요.',
    },
    // The mall id is the first host label of every Cafe24 URL; core checks it as a DNS label and against this pattern.
    // shortcut: Cafe24 documents no mall id format (examples are lower-case words); lower-case letters and digits, 2 to 30, is assumed. Loosen if a real mall is refused.
    shop: {
      pattern: MALL_ID.source,
      label: { en: 'Cafe24 mall ID', ko: '카페24 쇼핑몰 ID' },
    },
    authUrl: 'https://{shop}.cafe24api.com/api/v2/oauth/authorize',
    tokenUrl: 'https://{shop}.cafe24api.com/api/v2/oauth/token',
    // Confirmed: scopes are space-separated, the token request uses HTTP Basic, PKCE is OIDC-only.
    // shortcut: no revokeUrl: Cafe24's revoke endpoint is per mall and core's revoke takes one fixed URL. A disconnected shop's token
    // expires on its own (access 2 hours); add per-shop revoke when this matters.
    tokenAuthMethod: 'client_secret_basic',
    pkce: false,
    style: 'cafe24',
    allowedScopes: ['mall.read_order', 'mall.read_product'],
    baseScopes: [],
  },
  tools: [
    tool(
      {
        id: 'cafe24.list_orders',
        title: 'Cafe24 orders',
        summary:
          'List orders placed in a date range, newest first, optionally by order status. No buyer personal data.',
        description: '카페24 주문 목록',
        scope: 'mall.read_order',
      },
      {
        start_date: date('First day, YYYY-MM-DD.'),
        end_date: date(
          'Last day, YYYY-MM-DD, at most 90 days after start_date.',
        ),
        order_status: {
          type: 'array',
          items: { type: 'string', pattern: '^[NCRE]\\d{2}$' },
          maxItems: 10,
          description: 'Cafe24 order status codes such as N10 or N40.',
        },
        ...page,
      },
      ['start_date', 'end_date'],
      output({ orders: list }),
    ),
    tool(
      {
        id: 'cafe24.get_order',
        title: 'Cafe24 order',
        summary:
          'One order with its items, amounts and shipping state. No buyer personal data.',
        description: '카페24 주문 상세',
        scope: 'mall.read_order',
      },
      {
        order_id: {
          type: 'string',
          minLength: 1,
          maxLength: 40,
          pattern: '^[\\w-]+$',
        },
      },
      ['order_id'],
      output({ order_id: str, order_date: nullable, items: list }),
    ),
    tool(
      {
        id: 'cafe24.list_products',
        title: 'Cafe24 products',
        summary:
          'List products, optionally by name keyword, category number or display and selling state.',
        description: '카페24 상품 목록',
        scope: 'mall.read_product',
      },
      {
        keyword: { type: 'string', minLength: 1, maxLength: 100 },
        category: {
          type: 'integer',
          minimum: 1,
          description: 'Category number.',
        },
        display: { type: 'boolean', description: 'Shown in the shop.' },
        selling: { type: 'boolean', description: 'On sale.' },
        ...page,
      },
      [],
      output({ products: list }),
    ),
    tool(
      {
        id: 'cafe24.get_product',
        title: 'Cafe24 product',
        summary: 'One product with the stock of each variant.',
        description: '카페24 상품 상세',
        scope: 'mall.read_product',
      },
      { product_no: { type: 'integer', minimum: 1 } },
      ['product_no'],
      output({ product_no: int, product_name: nullable, variants: list }),
    ),
  ],
};
