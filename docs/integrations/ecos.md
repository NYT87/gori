# Setting up Bank of Korea ECOS

The ECOS tools need a free ECOS API key. Each workspace enters its own: the terms on commercial use, reuse through a hosted service and one key for several workspaces are not confirmed.

1. **Apply for a key** at [ecos.bok.or.kr/api](https://ecos.bok.or.kr/api/) after agreeing to its terms. ECOS asks for a name, phone number and email.
2. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.
3. **Test.** Call `ecos.list_key_statistics`.

## Running it

- The key goes in the request URL path and is never logged or returned. A key ECOS rejects answers `403 provider_key_invalid`.
- The call limit is unconfirmed (reports range from about 300 calls per 3 minutes to about 1,000 a day); when it is hit ECOS answers `ERROR-602`, mapped to `429 provider_rate_limited`.
- Credit the source: 한국은행 경제통계시스템.
