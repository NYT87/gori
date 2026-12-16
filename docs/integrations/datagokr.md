# Setting up data.go.kr

The data.go.kr tools need a [data.go.kr](https://www.data.go.kr) service key, with usage approved (활용신청) for each API the tools use: 금융위원회_기업기본정보 for `datagokr.search_companies`, 국토교통부_아파트 매매 실거래가 자료 for `datagokr.list_apartment_trades`, and 한국천문연구원_특일 정보 ([15012690](https://www.data.go.kr/data/15012690/openapi.do)) for `datagokr.list_holidays` and `datagokr.is_business_day`. Each of these APIs needs its own 활용신청 on the same key. There is no platform key: each workspace enters its own.

1. **Sign up** at [data.go.kr](https://www.data.go.kr).
2. **Apply for each API** (활용신청) on its page.
3. **Copy the service key** from My Page (마이페이지). The decoded and the URL-encoded form both work; one key covers every data.go.kr API it is approved for.
4. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.

## Running it

The tools return `{ total_count, page, page_size, items, source }`: `items` as the API gives them, and `source` naming the data set and agency. The holiday tools differ:

- `datagokr.list_holidays` (`{ year, month? }`) returns the public holidays (공휴일) as the API lists them: `locdate` (YYYYMMDD), `dateName` and `isHoliday`. Substitute holidays (대체공휴일) are listed once officially announced, so a future year may be empty or incomplete.
- `datagokr.is_business_day` (`{ date }`, YYYY-MM-DD) answers `{ date, is_business_day, reason, holiday_name?, source }`. It is false on a Saturday or Sunday (`reason: weekend`; Saturday counts as not a business day, and no provider call is made) or on a listed holiday (`reason: holiday`), otherwise true (`reason: weekday`). A weekday in a year for which the API lists no holidays at all (not published yet, or before the data begins in 2004) fails with `422 holiday_data_unavailable` instead of answering "business day". If the reply reports more records (`totalCount`) than it returned, it fails with `502 provider_error` rather than classify from an incomplete list. A holiday announced later (temporary, election or newly legislated) is not known until the API lists it, so a true answer for a far-future date can change. It does not model tax filing deadlines or bank holidays outside the official list.
- data.go.kr can refuse a server's address (`403 provider_ip_blocked`, codes `29` and `32`), or not answer at all from some regions, which shows as `502 provider_unavailable`. See [Providers that need a fixed Korean IP](../deployment.md#providers-that-need-a-fixed-korean-ip).

All three data sets are published with no restriction on use (이용허락범위 제한 없음). Cite the source when showing their data.
