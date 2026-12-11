# Setting up NTS business status

The NTS tools check a business registration number's status (`nts.business_status`) and whether a number, representative name and opening date match NTS's register (`nts.verify_business`). Both need a data.go.kr service key approved for 국세청_사업자등록정보 진위확인 및 상태조회 서비스. There is no platform key: each workspace enters its own.

1. **Apply for the service** at [data.go.kr](https://www.data.go.kr/data/15081808/openapi.do) (활용신청). It is free and approved automatically.
2. **Copy the service key** from My Page (마이페이지). The decoded and the URL-encoded form both work. The same key works for every data.go.kr API, so a workspace that already has one for [data.go.kr](datagokr.md) or [KRX](krx.md) can reuse it.
3. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.
4. **Test.** Call `nts.business_status` with one business registration number. A key NTS rejects answers `403 provider_key_invalid`; a key not approved for this service answers `403 provider_key_not_approved`.

## Running it

At most 100 numbers per call and 1,000,000 calls a day. A number NTS does not know is still in `data`, with `tax_type` saying it is not registered. Both tools check the number's check digit first: a mistyped number is `400 invalid_input` and uses no call. `nts.verify_business` checks one number per call; the representative's name is sent only to NTS and never returned, logged or stored.
