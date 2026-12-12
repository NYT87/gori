# Setting up Naver Commerce (SmartStore)

**Naver Commerce is a separate package, for Node or Docker only.** It is not part of `@gorihq/integrations`, and a Cloudflare Worker can never run it: Naver accepts calls only from registered fixed IPv4 addresses, which a Worker does not have. Install it with `npm install @gorihq/integration-naver-commerce` and list it in `gori.config.js` (below). It reads orders and inquiries from your own SmartStore through the Naver Commerce API, read-only, on the seller's own 내스토어 application, so each workspace enters its own application ID and secret.

Nothing is dispatched, answered or changed.

## Install and list it

```sh
npm install @gorihq/integration-naver-commerce
```

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import naverCommerce from '@gorihq/integration-naver-commerce';

export default {
  integrations: [...builtIn, { integration: naverCommerce, access: 'private' }],
};
```

In Docker, build an image that has the package installed next to Gori, or mount `node_modules`; see [writing an integration](../integrations.md#listing-it).

## Set up Naver

1. **Create the application.** In the [Commerce API Center](https://apicenter.commerce.naver.com) open **내스토어 애플리케이션** and create an application. Copy its **application ID** and **application secret** (it starts with `$2a$`).
2. **Enable the API groups** the tools need: **주문** (orders) and **문의** (inquiries). Customer inquiries (`list_customer_inquiries`) also need the **주문 판매자** group ([Naver FAQ](https://github.com/commerce-api-naver/commerce-api/discussions/1013)).
3. **Find the server's outbound IPv4 address.** On the server that runs Gori: `curl -4 https://ifconfig.me`. Behind NAT, this is the NAT's address.
4. **Register it** under **내스토어 애플리케이션 > API호출 IP**. At most 3 addresses, IPv4 only. Use a static address (an Elastic IP or similar) in a Korean region: Naver warns that addresses allocated outside Korea may not work well. Calls from any other address fail, and Gori reports `403 provider_ip_blocked`.
5. **Keep the server clock in sync** (NTP). Naver refuses a signature whose timestamp is ahead of its own clock or more than 5 minutes old.
6. **Enter the keys in Gori.** Open the workspace's **Integrations** tab, open **Naver Commerce**, choose **Add your own key**, and enter the application ID and secret.

## Tools

| Tool | Reads |
| --- | --- |
| `naver_commerce.list_orders` | Product orders in a window of at most 24 hours (`from`, optional `to`, `statuses`, `page`, `page_size` up to 300); orders up to 180 days old. |
| `naver_commerce.get_product_orders` | Detail of up to 300 product orders by id (`product_order_ids`). A read, although Naver takes it as a POST. |
| `naver_commerce.list_customer_inquiries` | Order inquiries (고객 문의): `start_date`, `end_date`, `answered`, `page`, `page_size` 10 to 200. |
| `naver_commerce.list_product_qnas` | Product questions (상품 문의): `start_date`, `end_date`, `answered`, `page`, `page_size` up to 100. |

Results are cut down to an allowlist: order and product order numbers, status, claim type and status, dates, product name, option, quantity, amounts, delivery company and tracking number.

## Personal data

By default no buyer data is returned. With `include_recipient: true` the order tools add the orderer's and recipient's name, phone and address, and the inquiry tool adds the inquirer's name. That is personal data: set it only when the task needs it. Customs codes, one-time certification numbers, door entry codes and coordinates are never returned. The free text of inquiries is returned as is. Nothing is stored.

## Errors

| Code | When |
| --- | --- |
| `provider_ip_blocked` (403) | The server's IP is not registered as an API호출 IP (`GW.IP_NOT_ALLOWED`). |
| `provider_key_invalid` (403) | Naver rejected the application ID or secret, the secret is not a valid `$2a$` value (cost 4 to 12), or the server clock is wrong (step 5). |
| `provider_key_not_approved` (403) | The application lacks the API group for this tool (Naver answers `401 GW.AUTHN` even with a fresh token). |
| `provider_rate_limited` (429) | Naver's rate limit or quota (`GW.RATE_LIMIT`, `GW.QUOTA_LIMIT`). Naver publishes no numbers. |
| `provider_unavailable` (502) | Network error or no answer within 15 seconds. |
| `provider_error` (502) | Anything else. Naver's body is never forwarded. |

Access tokens last about 3 hours; Gori caches one per saved key and issues a new one when Naver answers `401 GW.AUTHN`. Signing takes about 70 ms of CPU, a few times a day per key.
