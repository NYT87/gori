# Changelog

## [1.5.0](https://github.com/NYT87/gori/compare/integrations-v1.4.0...integrations-v1.5.0) (2026-12-17)


### Features

* add a keyless HWPX to text integration ([5e20f8e](https://github.com/NYT87/gori/commit/5e20f8ec54412dcf8d00778308d6491e085e49a4))
* read HWPX documents as text ([9778bce](https://github.com/NYT87/gori/commit/9778bce33e0a773f52b4d88a6bda88a45be815f6))


### Bug Fixes

* bound hostile HWPX files and keep text order, spans and deletions right ([b72aa30](https://github.com/NYT87/gori/commit/b72aa3063c3053336805d0b902fccaa2d8bdd501))
* check HWPX checksums, nested deletions and table memory ([5fbb7d7](https://github.com/NYT87/gori/commit/5fbb7d758b1e4ea08d99c0c1460376a8ff815e87))
* keep caption numbers, halve the unpacked limit for Workers, tidy review points ([0ee7496](https://github.com/NYT87/gori/commit/0ee74963e585019604ecbe50ed95c207c3313a1a))
* read outline headings, shared deletion ids and equation captions in HWPX ([2cf6f7a](https://github.com/NYT87/gori/commit/2cf6f7a0c0dc5cd4a10807f85a6e371cdab0d4f7))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @gorihq/core bumped from ^2.2.0 to ^2.3.0
  * peerDependencies
    * @gorihq/core bumped from ^2.2.0 to ^2.3.0

## [1.4.0](https://github.com/NYT87/gori/compare/integrations-v1.3.0...integrations-v1.4.0) (2026-12-16)


### Features

* add Delivery Tracker parcel tracking integration ([67650f7](https://github.com/NYT87/gori/commit/67650f738b249d3df238468f023fe6926596f6c9))
* add Delivery Tracker parcel tracking integration ([6cc51ca](https://github.com/NYT87/gori/commit/6cc51caad7ec42e8e4e800367add0b61c9e143e4))
* add KMA weather and TourAPI tools to the data.go.kr integration ([da62d0e](https://github.com/NYT87/gori/commit/da62d0edb684aaf71b6d5385a236b9a24d65336a))
* add KMA weather and TourAPI tools to the data.go.kr integration ([d7aefc2](https://github.com/NYT87/gori/commit/d7aefc2021c480bcd21c5a4c8fbbeaea78ed1bbf))
* show a readable summary of a held write on the approval screens ([01dbbf2](https://github.com/NYT87/gori/commit/01dbbf2917dce1c35ee35ba9d5f6de187f1df859))
* show a readable summary of a held write on the approval screens ([33f43ce](https://github.com/NYT87/gori/commit/33f43ce67ff9ae42127149b83e8146a5ce5078cf)), refs [#117](https://github.com/NYT87/gori/issues/117)


### Bug Fixes

* drop any phone format from parcel event descriptions ([6cadd91](https://github.com/NYT87/gori/commit/6cadd916f1e80eb07c057fd9fc4fc6c31122f8e7))
* follow KMA's guide on missing values, release times and the last forecast day ([bb66c10](https://github.com/NYT87/gori/commit/bb66c1078366e8b938ffbf3472159589c4abc09b))
* reject impossible forecast times and keep encoded quotes in links ([c9e9915](https://github.com/NYT87/gori/commit/c9e9915ae505acc48f2b5d79a5695e1d2f909392))
* report data.go.kr IP blocks and document foreign-IP results ([677c1b9](https://github.com/NYT87/gori/commit/677c1b9c77c913a71818cb13b3e7aa26a8832c46))
* report data.go.kr IP blocks and document foreign-IP results ([9db13a2](https://github.com/NYT87/gori/commit/9db13a2193d742eba5f412f251c8acc381df4b20))
* return the newest parcel events and map FORBIDDEN to a key error ([79e7212](https://github.com/NYT87/gori/commit/79e721276586f02180ae1c1f188a0c5afbc54df0))
* validate forecast timestamps and keep quotes in homepage links ([d2cbe21](https://github.com/NYT87/gori/commit/d2cbe21c3f402ee674680e94b18ed8330ae1a612))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @gorihq/core bumped from ^2.1.0 to ^2.2.0
  * peerDependencies
    * @gorihq/core bumped from ^2.1.0 to ^2.2.0

## [1.3.0](https://github.com/NYT87/gori/compare/integrations-v1.2.0...integrations-v1.3.0) (2026-12-11)


### Features

* add Bank of Korea ECOS economic statistics integration ([39b99a3](https://github.com/NYT87/gori/commit/39b99a3395325a07acf4c082d2c922f95c3f338e))
* add Bank of Korea ECOS integration and provider_key_invalid ([b74a1e1](https://github.com/NYT87/gori/commit/b74a1e19e2a57dc181c65834ada4eddd224de0e2))
* add Cafe24 integration for orders and products (reads) ([83299eb](https://github.com/NYT87/gori/commit/83299eb4f6e2554b818b822f67545de4a872f42f))
* add Cafe24 integration for orders and products (reads) ([a259e3a](https://github.com/NYT87/gori/commit/a259e3af87f01192ab2645e962007fffe4a9e721)), closes [#72](https://github.com/NYT87/gori/issues/72)
* add data.go.kr integration with company and apartment-trade tools ([938144a](https://github.com/NYT87/gori/commit/938144a5168d6b8361cfeb235dabcb6171f82fd6))
* add data.go.kr integration with company and apartment-trade tools ([ac61bec](https://github.com/NYT87/gori/commit/ac61bec68be0bfbbd747d98f0b69a0933b78d19b)), closes [#2](https://github.com/NYT87/gori/issues/2)
* add Google Calendar and Google Drive integrations ([1920cec](https://github.com/NYT87/gori/commit/1920cec7ea7aefc531bfce30965c3cc8725eb16b))
* add KIS read tools for quotes, balance and orders ([5796fa5](https://github.com/NYT87/gori/commit/5796fa513485f4d27da37a6677ab944b5258cfbe))
* add KIS read tools for quotes, balance and orders ([a9609dd](https://github.com/NYT87/gori/commit/a9609dd8f677ac9c9a3888880a9129c4ec359036)), closes [#9](https://github.com/NYT87/gori/issues/9)
* add KRX stock-market data integration ([ab82998](https://github.com/NYT87/gori/commit/ab829984277778bef924af1e1462ee0ccafcbf70))
* add KRX stock-market data integration ([8342272](https://github.com/NYT87/gori/commit/8342272ca23561797e2752d34da63392cd490d3e)), closes [#1](https://github.com/NYT87/gori/issues/1)
* add NTS business status tool ([e0f6778](https://github.com/NYT87/gori/commit/e0f67781d17aa441066d13aa6fb493938a9724ca))
* add NTS business status tool ([0b42f3c](https://github.com/NYT87/gori/commit/0b42f3c4ba8ca410a2fa0e29054e26a58038a7fe)), closes [#3](https://github.com/NYT87/gori/issues/3)
* add provider_key_invalid and harden ECOS input validation ([a6d9767](https://github.com/NYT87/gori/commit/a6d97676fbaf3bec0eeb76d03809aec8c06b6434))
* add Solapi SMS and Alimtalk tools ([bb45bc5](https://github.com/NYT87/gori/commit/bb45bc5dce589b5e664480658253ed200a91926e))
* add Solapi SMS and Alimtalk tools ([3e25ec1](https://github.com/NYT87/gori/commit/3e25ec11f36fadb4948bbd90a7182550e9874605)), closes [#5](https://github.com/NYT87/gori/issues/5)
* add the Korean law (법제처) MCP as a keyless integration ([1398ed3](https://github.com/NYT87/gori/commit/1398ed328bbcde6ed755642f1cf052865920c384))
* add the Korean law (법제처) MCP as a keyless integration ([9e1dd9e](https://github.com/NYT87/gori/commit/9e1dd9e5a51f0bb048bf1552339ebebd1b5984c6))
* **core:** add a shared, encrypted provider token cache ([71b6184](https://github.com/NYT87/gori/commit/71b61841ba366f3a987fe77f273c479d9e71c32f))
* **core:** add a shared, encrypted provider token cache ([bf65c33](https://github.com/NYT87/gori/commit/bf65c337e93a0583d3525de58307d787130bd6bd)), closes [#81](https://github.com/NYT87/gori/issues/81)
* **datagokr:** add Korean holidays and a business-day check ([afc5a41](https://github.com/NYT87/gori/commit/afc5a41fbd46aaef2efe4ffe227fc73135b9c98f))
* **datagokr:** add Korean holidays and a business-day check ([1a5a8ff](https://github.com/NYT87/gori/commit/1a5a8ffd610b2cac26af57109fe399ff880e97ed)), closes [#89](https://github.com/NYT87/gori/issues/89)
* **integrations:** add Google Calendar and Google Drive integrations ([c212f07](https://github.com/NYT87/gori/commit/c212f0762b771e1662e17dfecde255a8e6512d79))
* **naverworks:** add the Naver Works integration with calendar and task reads ([35f12a5](https://github.com/NYT87/gori/commit/35f12a57a0af64c0368255540e706d4a6c2110f2))
* **naverworks:** add the Naver Works integration with calendar and task reads ([8db3fdd](https://github.com/NYT87/gori/commit/8db3fdd01453680f03a5d4c0017e2b1e1a7f921b)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **nts:** add nts.verify_business and check the business-number checksum ([1b8bdc5](https://github.com/NYT87/gori/commit/1b8bdc58f2e5c07a253bc621262d6a2c1bd12e9e))
* **nts:** add nts.verify_business and check the business-number checksum ([c07f15d](https://github.com/NYT87/gori/commit/c07f15df1a0bd6600f905ec65f04a0d2e4eb52d8))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([644e553](https://github.com/NYT87/gori/commit/644e553e0d34112ea40d19a290e4b40affe87b50))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([187cfc5](https://github.com/NYT87/gori/commit/187cfc559893cef449fff2f774f07a02a40477a9)), closes [#92](https://github.com/NYT87/gori/issues/92)


### Bug Fixes

* accept ECOS item codes with an asterisk ([716cfdd](https://github.com/NYT87/gori/commit/716cfdd543dcbd4944fe99cbee15576cb449f06e))
* accept the A-prefixed ticker that krx.list_tickers returns ([f345135](https://github.com/NYT87/gori/commit/f3451350bc039b24f6e1fdf90f19e0142f28b852))
* cap data.go.kr and ECOS replies, count KIS requests and tidy small checks ([d55c0ec](https://github.com/NYT87/gori/commit/d55c0ecd061bfb947d7b56f82666c75bfc1a8b5f))
* cap data.go.kr and ECOS replies, count KIS requests and tidy small checks ([3b56d39](https://github.com/NYT87/gori/commit/3b56d39526af2831e0b18f2f5439ff111d386178))
* **core:** clean up late claims, cap issues to the lease, report skipped rotations ([f0d199b](https://github.com/NYT87/gori/commit/f0d199b52ea2c05a07cbd60f230ff76bb967af0f))
* **core:** close the remaining token cache races ([06582c4](https://github.com/NYT87/gori/commit/06582c4794a938217ecb5322b8bece0866a22398))
* **core:** make the token cache safe across key replacement and slow issues ([114661d](https://github.com/NYT87/gori/commit/114661d273caa8896c184d5012a693ced7c9a39f))
* count Solapi SMS length in bytes, Korean as two ([f74f78c](https://github.com/NYT87/gori/commit/f74f78c7050e2fae8972186a86834af4a7e132dc))
* **datagokr:** refuse to answer from an incomplete holiday list ([69cb1bd](https://github.com/NYT87/gori/commit/69cb1bdf4bf3881153b3cb8fd164b0e1b7be031c))
* guard billed Popbill collections, Solapi retries and member workspaces ([61cd455](https://github.com/NYT87/gori/commit/61cd455d3f6eee2d0dc1d13fb4f99d9af661cbd5))
* guard billed Popbill collections, Solapi retries and member workspaces ([5aab70d](https://github.com/NYT87/gori/commit/5aab70d565a8568546e42eb9dbf52acfc3ab75e2))
* harden data.go.kr XML parsing against malformed and edge-case responses ([fbce527](https://github.com/NYT87/gori/commit/fbce527f65ed8e1a735987b805b1752f7dd5a997))
* harden Drive queries, Google non-object answers and guide headings ([a4c9e26](https://github.com/NYT87/gori/commit/a4c9e264f7ee7bfedb5e72414760c32ee28bdf7d))
* harden Drive queries, Google non-object answers and guide headings ([b5ee601](https://github.com/NYT87/gori/commit/b5ee6018ad1434c6e6be5d8a78217ff466231335))
* **integrations:** address review of Google Calendar and Drive ([e735cd5](https://github.com/NYT87/gori/commit/e735cd511071ff4abea1f7d1665ed166596d4f6e))
* let Popbill invoice fields be null and read a text error code ([c700f51](https://github.com/NYT87/gori/commit/c700f51ca0fd5b96745620ef2d2a0c2ce5e0ad85))
* let Popbill invoice fields be null and read a text error code ([9d1c54c](https://github.com/NYT87/gori/commit/9d1c54c099b1f29528736b0335ccb7cfe5c94318))
* map law server error codes, skip the handshake, and cover keyless in dashboards and MCP instructions ([6b7da2e](https://github.com/NYT87/gori/commit/6b7da2ee5ede039ee6c53fd8cb38b19a65f6ed59))
* **naverworks:** revoke on disconnect, return recurrence and tighten the guide ([6b24716](https://github.com/NYT87/gori/commit/6b24716de4b8970f1625ca7e452493a4370a040e)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **naverworks:** validate id_token claims, handle refresh rotation and reject impossible dates ([0df5e29](https://github.com/NYT87/gori/commit/0df5e29b64564c60e23fb4aeb2b4aa0456f04a04)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **nts:** map key errors before the rate-limit fallback ([2004dc5](https://github.com/NYT87/gori/commit/2004dc5393c6f790777e4a2f7b012599f60e002d))
* **nts:** treat an unregistered key as provider_key_invalid ([4b550b5](https://github.com/NYT87/gori/commit/4b550b56e9af1fc914320c8d20c19181f05666c6))
* **popbill:** reject impossible dates and drop free-text item names ([9505585](https://github.com/NYT87/gori/commit/9505585863cc60c53842c324010ac22791f6db25))
* **popbill:** reject keys without a LinkID and tighten docs ([c86a7d6](https://github.com/NYT87/gori/commit/c86a7d6d8c190925f154563ed0f5a965d6498f0f))
* refuse impossible dates and dot calendar ids, fix the KIS month-end cutoff ([addccdd](https://github.com/NYT87/gori/commit/addccdda5898651e77cc6bc0f8d3a572cb8f9d6d))
* refuse impossible dates and dot calendar ids, fix the KIS month-end cutoff ([c4090de](https://github.com/NYT87/gori/commit/c4090de8fc0347791a0401de4ffbed1107c88f7e))
* send Alimtalk without Solapi's paid SMS fallback ([a9b57bc](https://github.com/NYT87/gori/commit/a9b57bc13e561aa7551586d94e02f4781cbfa993))
* treat a data.go.kr JSON success without a body as malformed ([2bc8de9](https://github.com/NYT87/gori/commit/2bc8de9bbc9bc58bdf3b4c9e126998fd6e565a45))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @gorihq/core bumped from ^2.0.0 to ^2.1.0
  * peerDependencies
    * @gorihq/core bumped from ^2.0.0 to ^2.1.0

## [1.2.0](https://github.com/NYT87/gori/compare/integrations-v1.1.0...integrations-v1.2.0) (2026-12-10)


### Features

* **dashboard:** list trigger instances and turn them off and on ([2ee76c3](https://github.com/NYT87/gori/commit/2ee76c3429fa0198a6d03c75110f27bfdb15a107))
* poll triggers, starting with OpenDART new disclosures ([f02910e](https://github.com/NYT87/gori/commit/f02910e3953e6e7a551f2f56290109d4f60886d6)), closes [#13](https://github.com/NYT87/gori/issues/13)


### Bug Fixes

* audit findings 6 to 20 (docs, storage, OAuth, integrations, invite limit) ([06e81f8](https://github.com/NYT87/gori/commit/06e81f8f6fa370a1b92a6bb362207534bdcdaff7))
* **integrations:** keep the Instagram container id on failure, map Gmail 404 and Kakao Search 429 ([9d91437](https://github.com/NYT87/gori/commit/9d91437ad06ed45a7dd71a55248a5265e3d29f76))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @gorihq/core bumped from ^1.1.0 to ^2.0.0
  * peerDependencies
    * @gorihq/core bumped from ^1.1.0 to ^2.0.0

## [1.1.0](https://github.com/NYT87/gori/compare/integrations-v1.0.0...integrations-v1.1.0) (2026-12-09)


### Features

* add Kakao address search tool ([07c826d](https://github.com/NYT87/gori/commit/07c826d38aa4cd1a0889827fe73fb92fdba6eb49))
* add Kakao address search tool ([5da35ed](https://github.com/NYT87/gori/commit/5da35ed8769b7acf599f354645bb9a54e7e219dc)), closes [#4](https://github.com/NYT87/gori/issues/4)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @gorihq/core bumped from ^1.0.0 to ^1.1.0
  * peerDependencies
    * @gorihq/core bumped from ^1.0.0 to ^1.1.0
