# Setting up Coupang (Wing)

**Coupang is a separate package, for Node or Docker only.** It is not part of `@gorihq/integrations`, and a Cloudflare Worker can never run it: Coupang accepts calls only from the IP addresses the seller registers in Wing (up to 10), and a Worker has no fixed outbound IP. Install it with `npm install @gorihq/integration-coupang` and list it in `gori.config.js` (below). It reads orders, products and inquiries from your own Coupang store through the Wing Open API, read-only, so each workspace enters its own access key, secret key and vendor ID.

Nothing is dispatched, answered or changed.

## Install and list it

```sh
npm install @gorihq/integration-coupang
```

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import coupang from '@gorihq/integration-coupang';

export default {
  integrations: [...builtIn, { integration: coupang, access: 'private' }],
};
```

In Docker, build an image that has the package installed next to Gori, or mount `node_modules`; see [writing an integration](../integrations.md#listing-it).

## Set up Coupang

1. **Find the server's outbound IP address.** On the server that runs Gori: `curl https://ifconfig.me`. Behind NAT, this is the NAT's address. It must be static (an Elastic IP or similar).
2. **Issue the key.** In Wing open **판매자정보 > 추가판매정보 > OPEN API 키 발급**. Only sellers with a verified business can issue one. Choose **자체개발** (self-developed), enter a company name, a URL and the server's IP address (up to 10 addresses, separated by commas), and copy the **access key**, **secret key** and **vendor ID** (업체코드, for example `A00012345`).
3. **Wait.** The key works at once, but access can take 24 hours; a reissue or a change of IPs takes about 30 minutes to apply, and until then calls fail with `401`.
4. **Enter the keys in Gori.** Open the workspace's **Integrations** tab, open **Coupang**, choose **Add your own key**, and enter the access key, secret key and vendor ID.

A seller has one key per vendor ID, and chooses **either** 연동업체 (a listed seller tool) **or** 자체개발. A seller that already uses a seller tool under 연동업체 cannot also add a 자체개발 key for Gori without giving that up. Never send the access or secret key to Coupang support.

### The key expires every 180 days

A key is valid for **180 days** from issue or reissue, then stops working. Wing turns on the reissue button 14 days before, and Coupang emails the seller two weeks and one week ahead. Reissue it in Wing, which gives a new access and secret key, and enter them in Gori (**Integrations > Coupang**). Until then every call answers `403 provider_key_invalid`.

## Tools

| Tool | Reads |
| --- | --- |
| `coupang.list_orders` | Order sheets created in a window of at most 31 days (`created_from`, `created_to`, `YYYY-MM-DD`), with a required `status` (`ACCEPT`, `INSTRUCT`, `DEPARTURE`, `DELIVERING`, `FINAL_DELIVERY`, `NONE_TRACKING`), `max_per_page` up to 50 and `next_token`. |
| `coupang.get_order` | One order sheet by `shipment_box_id`. |
| `coupang.list_products` | Seller products: optional `status`, `seller_product_name` (at most 20 characters), `max_per_page` up to 100, `next_token`. |
| `coupang.list_inquiries` | Product inquiries (상품 문의) in a window of at most 7 days (`start_date`, `end_date`), `answered_type` (`ALL`, `ANSWERED`, `NOANSWER`), `page_size` up to 50, `page_num`. |
| `coupang.list_call_center_inquiries` | Coupang call center inquiries (고객센터 문의) in a window of at most 7 days, `partner_counseling_status` (`NONE`, the default, means all; `ANSWER`, `NO_ANSWER`, `TRANSFER`), `page_size` up to 30, `page_num`. |

Dates are Korea time. Lists of orders and products answer `pagination.next_token` while there is a next page; pass it back as `next_token`. Inquiries page with `page_num`. Results are cut down to an allowlist: order ids, dates, status, shipping price, delivery company, invoice number and items (item and product ids, name, counts, prices, SKU code); product ids, name, status, brand, category and dates; inquiry ids, text, dates and answers. Money Coupang sends as `{ units, nanos }` is passed on unchanged.

## Personal data

No buyer or recipient name, phone number, safe number, address, postcode, delivery note or customs data is ever returned, and neither is a buyer's phone or email on an inquiry; there is no option to turn them on. The free text of inquiries and answers is returned as is and may contain what the buyer wrote. Nothing is stored.

## Rate limit

Coupang limits calls per vendor ID across all its APIs, on the order of 5 calls a second, and the threshold can change. Over it, Coupang answers `429` and Gori reports `provider_rate_limited`; calls work again after a few minutes. A seller tool on the same vendor ID shares the limit. Gori never retries. Each call is signed on its own, and a signature is valid for 5 minutes, so keep the server clock in sync (NTP).

## Errors

| Code | When |
| --- | --- |
| `provider_ip_blocked` (403) | The server's IP address is not registered in Wing (Coupang answers `403`). |
| `provider_key_invalid` (403) | Coupang answered `401`: a wrong, expired or reissued key, a wrong server clock, or a key not yet active; or the saved vendor ID or access key is malformed. |
| `provider_rate_limited` (429) | Coupang's rate limit (`429`). |
| `provider_unavailable` (502) | Network error or no answer within 15 seconds. |
| `provider_error` (502) | Anything else, including an HTTP 200 whose body says `code: "ERROR"`. Coupang's message is never forwarded. |
| `provider_not_configured` (503) | The access key, secret key or vendor ID is missing. |
