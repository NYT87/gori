# Setting up data.go.kr

The data.go.kr tools need a [data.go.kr](https://www.data.go.kr) service key, with usage approved (활용신청) for each API the tools use: 금융위원회_기업기본정보 for `datagokr.search_companies` and 국토교통부_아파트 매매 실거래가 자료 for `datagokr.list_apartment_trades`. There is no platform key: each workspace enters its own.

1. **Sign up** at [data.go.kr](https://www.data.go.kr).
2. **Apply for each API** (활용신청) on its page.
3. **Copy the service key** from My Page (마이페이지). The decoded and the URL-encoded form both work; one key covers every data.go.kr API it is approved for.
4. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.

## Running it

The tools return `{ total_count, page, page_size, items, source }`: `items` as the API gives them, and `source` naming the data set and agency. Both data sets are published with no restriction on use (이용허락범위 제한 없음); cite the source when showing their data.
