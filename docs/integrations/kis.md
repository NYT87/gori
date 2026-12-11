# Setting up KIS (한국투자증권)

The KIS tools read quotes and a 한국투자증권 account on the workspace's own app key. There is no platform key: each workspace enters its own. All tools are read-only; order tools are not offered.

1. **Get an app key and secret** from the [KIS Developers portal](https://apiportal.koreainvestment.com). Real and paper (모의투자) accounts have separate keys.
2. **Find the account number.** Its first 8 digits are `accountNumber` (CANO) and its last 2 are `productCode` (ACNT_PRDT_CD, usually `01`).
3. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input. Set `mode` to `real` or `paper` to match the key.
4. **Test.** Call `kis.get_price` with a ticker such as `005930`.

## Running it

KIS issues an access token for about 24 hours but lets one key issue a new one only about once a minute, and notifies the account owner of each. Gori keeps tokens in memory only, one per app key. See [the KIS notes in the configuration reference](../configuration.md#providers) for how this behaves on Node and on Cloudflare Workers, and for KIS's rate limits.
