# Setting up KRX

The KRX tools read Korea Exchange data through the Financial Services Commission's APIs on data.go.kr. They need a [data.go.kr](https://www.data.go.kr) general service key approved for each of these APIs:

| API | Number | Tools |
| --- | --- | --- |
| 금융위원회_주식시세정보 | 15094808 | `krx.get_stock_prices`, `krx.get_market_prices` |
| 금융위원회_지수시세정보 | 15094807 | `krx.get_index_prices` |
| 금융위원회_증권상품시세정보 | 15094806 | `krx.get_etf_prices` |
| 금융위원회_KRX상장종목정보 | 15094775 | `krx.list_tickers` |

1. **Apply for each API** (활용신청) on its data.go.kr page.
2. **Copy the service key** from My Page (마이페이지), in its Decoding or Encoding form.
3. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.

## Running it

- A tool whose API the key is not approved for answers `403 provider_key_not_approved`.
- The data is not real time: a trading day is published after 1 p.m. KST on the next business day.
- data.go.kr can refuse a server's address (`403 provider_ip_blocked`, codes `29` and `32`), or not answer at all from some regions, which shows as `502 provider_unavailable`. See [Providers that need a fixed Korean IP](../deployment.md#providers-that-need-a-fixed-korean-ip).
- A development account allows 10,000 calls a day per API.
- The data is KRX's, licensed KOGL Type 4: credit the source (금융위원회, 한국거래소), no commercial use, and no providing it to third parties. That is why there is no platform key: each workspace enters its own.
