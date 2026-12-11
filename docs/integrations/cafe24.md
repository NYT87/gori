# Setting up Cafe24

Cafe24 connects a shop for the order and product read tools. Each shop is its own connection, made with its mall ID.

1. **Register an app.** In the [Cafe24 Developers center](https://developers.cafe24.com), create an app, add the Gori redirect URI `<GORI_PUBLIC_URL>/v1/oauth/callback`, and select the order and product read permissions (`mall.read_order`, `mall.read_product`). Copy its client ID and secret. Whether a public app needs Cafe24's review before other shops can install it is not confirmed; a self-hosted Gori can register its own app.
2. **Enter the app in Gori.** On the dashboard's **Integrations** page open **Cafe24**, choose Configure, and enter the client ID and secret, and tick the two permissions.
3. **Connect a shop.** On the workspace's **Cafe24** page choose Connect and enter the shop's mall ID (Reconnect reuses it). Through the API, call `POST /v1/connections/start` with `{ "provider": "cafe24", "shop": "<mall id>" }`, open the returned `authorize_url` as the shop's admin and approve.
4. **Test.** Call `cafe24.list_orders` with a date range.

## Running it

An access token lasts 2 hours and a refresh token 2 weeks, renewed on use; a shop idle for longer, or one whose admin removes the app, answers `409 connection_expired` and shows "Needs reconnecting". Disconnecting in Gori does not revoke the token at Cafe24 (it expires on its own); remove the app in the shop's admin to end it at once. Cafe24's rate limit answers `429 provider_rate_limited`.
