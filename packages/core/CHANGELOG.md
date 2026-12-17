# Changelog

## [2.3.0](https://github.com/NYT87/gori/compare/core-v2.2.0...core-v2.3.0) (2026-12-17)


### Features

* add a keyless HWPX to text integration ([5e20f8e](https://github.com/NYT87/gori/commit/5e20f8ec54412dcf8d00778308d6491e085e49a4))
* read HWPX documents as text ([9778bce](https://github.com/NYT87/gori/commit/9778bce33e0a773f52b4d88a6bda88a45be815f6))


### Bug Fixes

* bound hostile HWPX files and keep text order, spans and deletions right ([b72aa30](https://github.com/NYT87/gori/commit/b72aa3063c3053336805d0b902fccaa2d8bdd501))
* keep caption numbers, halve the unpacked limit for Workers, tidy review points ([0ee7496](https://github.com/NYT87/gori/commit/0ee74963e585019604ecbe50ed95c207c3313a1a))

## [2.2.0](https://github.com/NYT87/gori/compare/core-v2.1.0...core-v2.2.0) (2026-12-16)


### Features

* add Delivery Tracker parcel tracking integration ([67650f7](https://github.com/NYT87/gori/commit/67650f738b249d3df238468f023fe6926596f6c9))
* add Delivery Tracker parcel tracking integration ([6cc51ca](https://github.com/NYT87/gori/commit/6cc51caad7ec42e8e4e800367add0b61c9e143e4))
* add KMA weather and TourAPI tools to the data.go.kr integration ([da62d0e](https://github.com/NYT87/gori/commit/da62d0edb684aaf71b6d5385a236b9a24d65336a))
* add KMA weather and TourAPI tools to the data.go.kr integration ([d7aefc2](https://github.com/NYT87/gori/commit/d7aefc2021c480bcd21c5a4c8fbbeaea78ed1bbf))
* add Naver Commerce (SmartStore) read-only integration package ([acc5e2c](https://github.com/NYT87/gori/commit/acc5e2c979b90fba522b06de6a4b9bd0e3013b8d))
* add Naver Commerce (SmartStore) read-only integration package ([41a2e8b](https://github.com/NYT87/gori/commit/41a2e8baba4de49b8855414ea663cd5832e52d38))
* post the approval link to Slack, Discord or Telegram ([ae38737](https://github.com/NYT87/gori/commit/ae38737f4b5ed17a4dad40c84e19892f4e712780))
* post the approval link to Slack, Discord or Telegram ([1eb06ba](https://github.com/NYT87/gori/commit/1eb06bafc6e2bb7fb9de6ba0372cf12c83ba5037)), refs [#49](https://github.com/NYT87/gori/issues/49)
* show a readable summary of a held write on the approval screens ([01dbbf2](https://github.com/NYT87/gori/commit/01dbbf2917dce1c35ee35ba9d5f6de187f1df859))
* show a readable summary of a held write on the approval screens ([33f43ce](https://github.com/NYT87/gori/commit/33f43ce67ff9ae42127149b83e8146a5ce5078cf)), refs [#117](https://github.com/NYT87/gori/issues/117)


### Bug Fixes

* keep a failing async review from ending the process ([bff56be](https://github.com/NYT87/gori/commit/bff56beab0db3160966204ee91be4e8c5c63cb68))
* report data.go.kr IP blocks and document foreign-IP results ([677c1b9](https://github.com/NYT87/gori/commit/677c1b9c77c913a71818cb13b3e7aa26a8832c46))
* report data.go.kr IP blocks and document foreign-IP results ([9db13a2](https://github.com/NYT87/gori/commit/9db13a2193d742eba5f412f251c8acc381df4b20))

## [2.1.0](https://github.com/NYT87/gori/compare/core-v2.0.0...core-v2.1.0) (2026-12-11)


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
* **dashboard:** link each integration and custom MCP to its setup guide ([6ae2f70](https://github.com/NYT87/gori/commit/6ae2f70e8baa8d3f3cbe161fb62c0a1ac67b1276))
* **dashboard:** link each integration and custom MCP to its setup guide ([07623c6](https://github.com/NYT87/gori/commit/07623c64995b3a4d2a07d4af8cb4995c3f072d0e))
* **datagokr:** add Korean holidays and a business-day check ([afc5a41](https://github.com/NYT87/gori/commit/afc5a41fbd46aaef2efe4ffe227fc73135b9c98f))
* **datagokr:** add Korean holidays and a business-day check ([1a5a8ff](https://github.com/NYT87/gori/commit/1a5a8ffd610b2cac26af57109fe399ff880e97ed)), closes [#89](https://github.com/NYT87/gori/issues/89)
* **integrations:** add Google Calendar and Google Drive integrations ([c212f07](https://github.com/NYT87/gori/commit/c212f0762b771e1662e17dfecde255a8e6512d79))
* list only the tools a workspace can run ([e1e56be](https://github.com/NYT87/gori/commit/e1e56be40ae1156cc5dd76c857b8ee736e493da6))
* list only the tools a workspace can run ([db69019](https://github.com/NYT87/gori/commit/db69019ce2b1ff26d35ae84908351e3f9ed1b624))
* **naverworks:** add the Naver Works integration with calendar and task reads ([35f12a5](https://github.com/NYT87/gori/commit/35f12a57a0af64c0368255540e706d4a6c2110f2))
* **naverworks:** add the Naver Works integration with calendar and task reads ([8db3fdd](https://github.com/NYT87/gori/commit/8db3fdd01453680f03a5d4c0017e2b1e1a7f921b)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **nts:** add nts.verify_business and check the business-number checksum ([1b8bdc5](https://github.com/NYT87/gori/commit/1b8bdc58f2e5c07a253bc621262d6a2c1bd12e9e))
* **nts:** add nts.verify_business and check the business-number checksum ([c07f15d](https://github.com/NYT87/gori/commit/c07f15df1a0bd6600f905ec65f04a0d2e4eb52d8))
* optional self sign-up with GORI_SIGNUP ([04c4688](https://github.com/NYT87/gori/commit/04c4688a5e6842dab0bd03ed6ded3c7195e19403))
* optional self sign-up with GORI_SIGNUP ([#68](https://github.com/NYT87/gori/issues/68)) ([dca7e2e](https://github.com/NYT87/gori/commit/dca7e2ec39194c3536275aca28a4181a12da6562))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([644e553](https://github.com/NYT87/gori/commit/644e553e0d34112ea40d19a290e4b40affe87b50))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([187cfc5](https://github.com/NYT87/gori/commit/187cfc559893cef449fff2f774f07a02a40477a9)), closes [#92](https://github.com/NYT87/gori/issues/92)
* send a new user with no workspace straight to Create workspace ([#68](https://github.com/NYT87/gori/issues/68)) ([d5ebe44](https://github.com/NYT87/gori/commit/d5ebe4476b22ab21758454e7597ac00af865b456))
* workspace owners, and let a signed-in member create a workspace ([75350b0](https://github.com/NYT87/gori/commit/75350b0c1fa0521c0288fc675c09c8507bf048d4))
* workspace owners, and let a signed-in member create a workspace ([#67](https://github.com/NYT87/gori/issues/67)) ([98613db](https://github.com/NYT87/gori/commit/98613db45569f009b5138ed6e3be4c2dd0364161))


### Bug Fixes

* cap data.go.kr and ECOS replies, count KIS requests and tidy small checks ([d55c0ec](https://github.com/NYT87/gori/commit/d55c0ecd061bfb947d7b56f82666c75bfc1a8b5f))
* cap data.go.kr and ECOS replies, count KIS requests and tidy small checks ([3b56d39](https://github.com/NYT87/gori/commit/3b56d39526af2831e0b18f2f5439ff111d386178))
* **core:** clean up late claims, cap issues to the lease, report skipped rotations ([f0d199b](https://github.com/NYT87/gori/commit/f0d199b52ea2c05a07cbd60f230ff76bb967af0f))
* **core:** close the remaining token cache races ([06582c4](https://github.com/NYT87/gori/commit/06582c4794a938217ecb5322b8bece0866a22398))
* **core:** make the token cache safe across key replacement and slow issues ([114661d](https://github.com/NYT87/gori/commit/114661d273caa8896c184d5012a693ced7c9a39f))
* guard billed Popbill collections, Solapi retries and member workspaces ([61cd455](https://github.com/NYT87/gori/commit/61cd455d3f6eee2d0dc1d13fb4f99d9af661cbd5))
* guard billed Popbill collections, Solapi retries and member workspaces ([5aab70d](https://github.com/NYT87/gori/commit/5aab70d565a8568546e42eb9dbf52acfc3ab75e2))
* keep a member's workspace creates under the cap and leave none behind ([f4c970d](https://github.com/NYT87/gori/commit/f4c970d75e8869fed3c664e3b3d71309edb33353))
* list an OAuth integration only for an account a call can use ([e382acd](https://github.com/NYT87/gori/commit/e382acdc6b70674a6c8a8c9b4ea5b960140ce427))
* map law server error codes, skip the handshake, and cover keyless in dashboards and MCP instructions ([6b7da2e](https://github.com/NYT87/gori/commit/6b7da2ee5ede039ee6c53fd8cb38b19a65f6ed59))
* **naverworks:** revoke on disconnect, return recurrence and tighten the guide ([6b24716](https://github.com/NYT87/gori/commit/6b24716de4b8970f1625ca7e452493a4370a040e)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **naverworks:** validate id_token claims, handle refresh rotation and reject impossible dates ([0df5e29](https://github.com/NYT87/gori/commit/0df5e29b64564c60e23fb4aeb2b4aa0456f04a04)), closes [#6](https://github.com/NYT87/gori/issues/6)
* **oauth:** split granted scopes on commas only for Naver Works ([0a6def2](https://github.com/NYT87/gori/commit/0a6def23a42c521b0d0dcd3addf4203df0601fe5)), closes [#6](https://github.com/NYT87/gori/issues/6)

## [2.0.0](https://github.com/NYT87/gori/compare/core-v1.1.0...core-v2.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* a plugin's integrations hook is no longer called unless the startup config sets dynamicIntegrations: true. A deployment that relies on the hook must set the flag, or the private integrations the plugin opened answer 403 integration_not_enabled.
* **core:** connection API by integration with per-connection scopes
* **core:** start and complete OAuth connections per integration

### Features

* **core:** connection API by integration with per-connection scopes ([b990104](https://github.com/NYT87/gori/commit/b990104cd0e880014647a5e1e1aa5f510cc1cf9a))
* **core:** derive each integration's permissions from its tools ([c5a9324](https://github.com/NYT87/gori/commit/c5a9324b6535ceb05c528d3aab2f8a66192c8253))
* **core:** resolve a tool's connection within its integration ([33f5f63](https://github.com/NYT87/gori/commit/33f5f630382053eb1e14e1c3475ce2ba74fc626b))
* **core:** start and complete OAuth connections per integration ([ec77fe0](https://github.com/NYT87/gori/commit/ec77fe0c06ee86fe845bbc63f32503416c9d0fd2))
* **dashboard:** choose permissions per connection; app scopes as a limit ([cc44604](https://github.com/NYT87/gori/commit/cc446041dfa0c6cfcc5d39f9148f8aa16472ca77))
* **dashboard:** list trigger instances and turn them off and on ([2ee76c3](https://github.com/NYT87/gori/commit/2ee76c3429fa0198a6d03c75110f27bfdb15a107))
* manage trigger instances over the API ([a0213d2](https://github.com/NYT87/gori/commit/a0213d203c92750923566c68d9b188c75c4d2f08)), closes [#13](https://github.com/NYT87/gori/issues/13)
* **members:** limit a workspace's members to 50 invites a day ([67d4bb5](https://github.com/NYT87/gori/commit/67d4bb508074b8b1552b18f82151b4c223e27669))
* poll triggers, starting with OpenDART new disclosures ([f02910e](https://github.com/NYT87/gori/commit/f02910e3953e6e7a551f2f56290109d4f60886d6)), closes [#13](https://github.com/NYT87/gori/issues/13)
* take a startup config in the entry points and ask plugins for integrations only when it says so ([a1535a2](https://github.com/NYT87/gori/commit/a1535a2332873e8e8709ec72cde38c7d61ce27fa)), closes [#52](https://github.com/NYT87/gori/issues/52)
* tell people when a write waits for approval ([ac19a8d](https://github.com/NYT87/gori/commit/ac19a8d784c2d37996c8016af92bf6143e599aa9))
* tell people when a write waits for approval ([fb5aa9f](https://github.com/NYT87/gori/commit/fb5aa9fe7f50c148bbc7582868bf7299e8594734)), closes [#48](https://github.com/NYT87/gori/issues/48)


### Bug Fixes

* address review of the audit fixes ([cba315c](https://github.com/NYT87/gori/commit/cba315cb083fb372eb479f71c2ce61f4400c5756))
* **admin:** answer 400 for a relative time too large for a date ([fa67e2a](https://github.com/NYT87/gori/commit/fa67e2af5cfc58a731584e893e7ca7fe7d696fb7))
* apply the small cleanups from the repo audit ([9ccf766](https://github.com/NYT87/gori/commit/9ccf76636295cd418f9bc7299e8fc0ed78d1c8a5))
* apply the small cleanups from the repo audit ([f4107a0](https://github.com/NYT87/gori/commit/f4107a0eb0fcc70358f80404bba797c07b0774f9)), closes [#43](https://github.com/NYT87/gori/issues/43)
* **approvals:** email members once per batch of waiting writes ([4eac1e5](https://github.com/NYT87/gori/commit/4eac1e5c7ae8797f4664309632131ddb5cb1f75e))
* **approvals:** email members once per batch of waiting writes ([624bd9e](https://github.com/NYT87/gori/commit/624bd9e5c8d46cba879209b511eec7198ef10732))
* audit findings 6 to 20 (docs, storage, OAuth, integrations, invite limit) ([06e81f8](https://github.com/NYT87/gori/commit/06e81f8f6fa370a1b92a6bb362207534bdcdaff7))
* **core:** return custom MCP dashboard flows to the server's page ([5b708cc](https://github.com/NYT87/gori/commit/5b708cc6c144382a37679c102087b37c09ed29a6))
* **core:** save only the scopes a connection asked for ([bdf1d95](https://github.com/NYT87/gori/commit/bdf1d95cce2e8d59c4ee80fa30e770d2097a62b8))
* harden OAuth refresh, member sign-in and webhook delivery ([3b5639f](https://github.com/NYT87/gori/commit/3b5639fd25ed27ebe0c0f3a8e169eec41b3f0ae5))
* harden OAuth refresh, member sign-in and webhook delivery ([f0ed67c](https://github.com/NYT87/gori/commit/f0ed67c6dfa0a85306af65ae622fd1ae2b392fbc))
* **integrations:** keep the Instagram container id on failure, map Gmail 404 and Kakao Search 429 ([9d91437](https://github.com/NYT87/gori/commit/9d91437ad06ed45a7dd71a55248a5265e3d29f76))
* keep no hash of a sign-in code, and share the admin and dashboard routing ([65fde71](https://github.com/NYT87/gori/commit/65fde714be2c08277ba260175be24d7fe172e2a1))
* lower custom MCP url and api_key limits to fit the body cap ([b49e212](https://github.com/NYT87/gori/commit/b49e212ce69f0537c815d1b79959517b1074da0e))
* lower custom MCP url and api_key limits to fit the body cap ([c20a0c0](https://github.com/NYT87/gori/commit/c20a0c0829623ddb24d01152560733cfbb20918a)), closes [#42](https://github.com/NYT87/gori/issues/42)
* **oauth:** cap the size of OAuth answers read into memory ([5080cb8](https://github.com/NYT87/gori/commit/5080cb886242bf429f8423ffbd863df24cdc9b27))
* **oauth:** cap the size of OAuth answers read into memory ([5b3f6a0](https://github.com/NYT87/gori/commit/5b3f6a0eded840a8fc5d04823facbc89e11a3258))
* **oauth:** check a start label as storage does, and share the authorize URL builder ([024e3f0](https://github.com/NYT87/gori/commit/024e3f0609c90488a4dbf181d94c120c58867e6b))
* **triggers:** keep polling the other triggers when one throws ([7ac1fa0](https://github.com/NYT87/gori/commit/7ac1fa0baf40d81f868ca90e678d4606815827a2))
* **triggers:** keep polling the other triggers when one throws ([291115e](https://github.com/NYT87/gori/commit/291115eb7690b7a78814d287bb1f0fad9b4fa886))
* **triggers:** keep the cursor when a trigger event cannot be queued ([bfc7335](https://github.com/NYT87/gori/commit/bfc7335d2e5ea8a2f8f66b95873f10b1e34067cd))
* **triggers:** keep the cursor when a trigger event cannot be queued ([07c34bb](https://github.com/NYT87/gori/commit/07c34bbf69b9182bf859551abd36b47b308b2cc6)), closes [#41](https://github.com/NYT87/gori/issues/41)
* **webhooks:** refuse local host names as webhook URLs ([1279928](https://github.com/NYT87/gori/commit/12799286d5e722e8b8fc4ff114ed2a15491c187f))
* **webhooks:** refuse local host names as webhook URLs; document sign-in lockout ([fb7621c](https://github.com/NYT87/gori/commit/fb7621c9bac49ce2263defcb097626d19342a811))

## [1.1.0](https://github.com/NYT87/gori/compare/core-v1.0.0...core-v1.1.0) (2026-12-09)


### Features

* add Kakao address search tool ([07c826d](https://github.com/NYT87/gori/commit/07c826d38aa4cd1a0889827fe73fb92fdba6eb49))
* add Kakao address search tool ([5da35ed](https://github.com/NYT87/gori/commit/5da35ed8769b7acf599f354645bb9a54e7e219dc)), closes [#4](https://github.com/NYT87/gori/issues/4)


### Bug Fixes

* **ci:** break the release-please dependency cycle and publish only on release ([9924f1a](https://github.com/NYT87/gori/commit/9924f1a47e70235c84d465f864fd4f2e5416d9b7))
* **ci:** break the release-please dependency cycle and publish only on release ([f2b448b](https://github.com/NYT87/gori/commit/f2b448b7ba0c83c9e086b9ad99d5ba9d958f3615))
