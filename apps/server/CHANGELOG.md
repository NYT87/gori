# Changelog

## [2.2.1](https://github.com/NYT87/gori/compare/server-v2.2.0...server-v2.2.1) (2026-12-17)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.2.0 to ^2.3.0
    * @gorihq/integrations bumped from ^1.4.0 to ^1.5.0

## [2.2.0](https://github.com/NYT87/gori/compare/server-v2.1.0...server-v2.2.0) (2026-12-16)


### Features

* post the approval link to Slack, Discord or Telegram ([ae38737](https://github.com/NYT87/gori/commit/ae38737f4b5ed17a4dad40c84e19892f4e712780))
* post the approval link to Slack, Discord or Telegram ([1eb06ba](https://github.com/NYT87/gori/commit/1eb06bafc6e2bb7fb9de6ba0372cf12c83ba5037)), refs [#49](https://github.com/NYT87/gori/issues/49)
* show a readable summary of a held write on the approval screens ([01dbbf2](https://github.com/NYT87/gori/commit/01dbbf2917dce1c35ee35ba9d5f6de187f1df859))
* show a readable summary of a held write on the approval screens ([33f43ce](https://github.com/NYT87/gori/commit/33f43ce67ff9ae42127149b83e8146a5ce5078cf)), refs [#117](https://github.com/NYT87/gori/issues/117)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.1.0 to ^2.2.0
    * @gorihq/integrations bumped from ^1.3.0 to ^1.4.0

## [2.1.0](https://github.com/NYT87/gori/compare/server-v2.0.0...server-v2.1.0) (2026-12-11)


### Features

* **core:** add a shared, encrypted provider token cache ([71b6184](https://github.com/NYT87/gori/commit/71b61841ba366f3a987fe77f273c479d9e71c32f))
* list only the tools a workspace can run ([e1e56be](https://github.com/NYT87/gori/commit/e1e56be40ae1156cc5dd76c857b8ee736e493da6))
* list only the tools a workspace can run ([db69019](https://github.com/NYT87/gori/commit/db69019ce2b1ff26d35ae84908351e3f9ed1b624))
* optional self sign-up with GORI_SIGNUP ([04c4688](https://github.com/NYT87/gori/commit/04c4688a5e6842dab0bd03ed6ded3c7195e19403))
* optional self sign-up with GORI_SIGNUP ([#68](https://github.com/NYT87/gori/issues/68)) ([dca7e2e](https://github.com/NYT87/gori/commit/dca7e2ec39194c3536275aca28a4181a12da6562))
* workspace owners, and let a signed-in member create a workspace ([75350b0](https://github.com/NYT87/gori/commit/75350b0c1fa0521c0288fc675c09c8507bf048d4))
* workspace owners, and let a signed-in member create a workspace ([#67](https://github.com/NYT87/gori/issues/67)) ([98613db](https://github.com/NYT87/gori/commit/98613db45569f009b5138ed6e3be4c2dd0364161))


### Bug Fixes

* **core:** clean up late claims, cap issues to the lease, report skipped rotations ([f0d199b](https://github.com/NYT87/gori/commit/f0d199b52ea2c05a07cbd60f230ff76bb967af0f))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.0.0 to ^2.1.0
    * @gorihq/integrations bumped from ^1.2.0 to ^1.3.0
    * @gorihq/storage bumped from ^2.0.0 to ^2.1.0

## [2.0.0](https://github.com/NYT87/gori/compare/server-v1.1.0...server-v2.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* a plugin's integrations hook is no longer called unless the startup config sets dynamicIntegrations: true. A deployment that relies on the hook must set the flag, or the private integrations the plugin opened answer 403 integration_not_enabled.
* **core:** connection API by integration with per-connection scopes
* **core:** start and complete OAuth connections per integration

### Features

* **core:** connection API by integration with per-connection scopes ([b990104](https://github.com/NYT87/gori/commit/b990104cd0e880014647a5e1e1aa5f510cc1cf9a))
* **core:** start and complete OAuth connections per integration ([ec77fe0](https://github.com/NYT87/gori/commit/ec77fe0c06ee86fe845bbc63f32503416c9d0fd2))
* take a startup config in the entry points and ask plugins for integrations only when it says so ([a1535a2](https://github.com/NYT87/gori/commit/a1535a2332873e8e8709ec72cde38c7d61ce27fa)), closes [#52](https://github.com/NYT87/gori/issues/52)


### Bug Fixes

* apply the small cleanups from the repo audit ([9ccf766](https://github.com/NYT87/gori/commit/9ccf76636295cd418f9bc7299e8fc0ed78d1c8a5))
* apply the small cleanups from the repo audit ([f4107a0](https://github.com/NYT87/gori/commit/f4107a0eb0fcc70358f80404bba797c07b0774f9)), closes [#43](https://github.com/NYT87/gori/issues/43)
* **core:** return custom MCP dashboard flows to the server's page ([5b708cc](https://github.com/NYT87/gori/commit/5b708cc6c144382a37679c102087b37c09ed29a6))
* harden OAuth refresh, member sign-in and webhook delivery ([3b5639f](https://github.com/NYT87/gori/commit/3b5639fd25ed27ebe0c0f3a8e169eec41b3f0ae5))
* harden OAuth refresh, member sign-in and webhook delivery ([f0ed67c](https://github.com/NYT87/gori/commit/f0ed67c6dfa0a85306af65ae622fd1ae2b392fbc))
* **server:** log the error name when a request fails unexpectedly ([032c5ad](https://github.com/NYT87/gori/commit/032c5adcd6412c1b6b5196ebac300e5fdcefdbc6))
* **server:** log unexpected request failures; steady the poll rate-limit test ([3259086](https://github.com/NYT87/gori/commit/325908627e17c5427e665d31170d75fe9175e2d0))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^1.1.0 to ^2.0.0
    * @gorihq/integrations bumped from ^1.1.0 to ^1.2.0
    * @gorihq/storage bumped from ^1.0.0 to ^2.0.0

## [1.1.0](https://github.com/NYT87/gori/compare/server-v1.0.0...server-v1.1.0) (2026-12-09)


### Features

* add Kakao address search tool ([07c826d](https://github.com/NYT87/gori/commit/07c826d38aa4cd1a0889827fe73fb92fdba6eb49))
* add Kakao address search tool ([5da35ed](https://github.com/NYT87/gori/commit/5da35ed8769b7acf599f354645bb9a54e7e219dc)), closes [#4](https://github.com/NYT87/gori/issues/4)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^1.0.0 to ^1.1.0
    * @gorihq/integrations bumped from ^1.0.0 to ^1.1.0
