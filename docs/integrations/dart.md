# Setting up OpenDART

OpenDART needs the 40-character API key from [opendart.fss.or.kr](https://opendart.fss.or.kr), one per member. OpenDART's terms forbid letting third parties use a key, so there is no platform key: each workspace enters its own.

1. **Get a key.** Sign up at [opendart.fss.or.kr](https://opendart.fss.or.kr) and apply for an API key (인증키 신청). Copy the key from the site once it is issued.
2. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.
3. **Test.** Call `dart.list_disclosures` with a recent date range.

## Running it

OpenDART allows about 20,000 calls a day per key; past that, calls answer `429 provider_rate_limited`. `dart.get_company` and the report tools take the 8-digit DART `corp_code` that search results return. The `dart.new_disclosures` [trigger](../operations.md#triggers) watches up to 10 companies for new filings.
