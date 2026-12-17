# Changelog

## [2.2.1](https://github.com/NYT87/gori/compare/worker-v2.2.0...worker-v2.2.1) (2026-12-17)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.2.0 to ^2.3.0
    * @gorihq/integrations bumped from ^1.4.0 to ^1.5.0

## [2.2.0](https://github.com/NYT87/gori/compare/worker-v2.1.0...worker-v2.2.0) (2026-12-16)


### Features

* post the approval link to Slack, Discord or Telegram ([ae38737](https://github.com/NYT87/gori/commit/ae38737f4b5ed17a4dad40c84e19892f4e712780))
* post the approval link to Slack, Discord or Telegram ([1eb06ba](https://github.com/NYT87/gori/commit/1eb06bafc6e2bb7fb9de6ba0372cf12c83ba5037)), refs [#49](https://github.com/NYT87/gori/issues/49)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.1.0 to ^2.2.0
    * @gorihq/integrations bumped from ^1.3.0 to ^1.4.0

## [2.1.0](https://github.com/NYT87/gori/compare/worker-v2.0.0...worker-v2.1.0) (2026-12-11)


### Features

* optional self sign-up with GORI_SIGNUP ([04c4688](https://github.com/NYT87/gori/commit/04c4688a5e6842dab0bd03ed6ded3c7195e19403))
* optional self sign-up with GORI_SIGNUP ([#68](https://github.com/NYT87/gori/issues/68)) ([dca7e2e](https://github.com/NYT87/gori/commit/dca7e2ec39194c3536275aca28a4181a12da6562))
* workspace owners, and let a signed-in member create a workspace ([75350b0](https://github.com/NYT87/gori/commit/75350b0c1fa0521c0288fc675c09c8507bf048d4))
* workspace owners, and let a signed-in member create a workspace ([#67](https://github.com/NYT87/gori/issues/67)) ([98613db](https://github.com/NYT87/gori/commit/98613db45569f009b5138ed6e3be4c2dd0364161))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^2.0.0 to ^2.1.0
    * @gorihq/integrations bumped from ^1.2.0 to ^1.3.0
    * @gorihq/storage bumped from ^2.0.0 to ^2.1.0

## [2.0.0](https://github.com/NYT87/gori/compare/worker-v1.0.1...worker-v2.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* a plugin's integrations hook is no longer called unless the startup config sets dynamicIntegrations: true. A deployment that relies on the hook must set the flag, or the private integrations the plugin opened answer 403 integration_not_enabled.

### Features

* take a startup config in the entry points and ask plugins for integrations only when it says so ([a1535a2](https://github.com/NYT87/gori/commit/a1535a2332873e8e8709ec72cde38c7d61ce27fa)), closes [#52](https://github.com/NYT87/gori/issues/52)


### Bug Fixes

* harden OAuth refresh, member sign-in and webhook delivery ([3b5639f](https://github.com/NYT87/gori/commit/3b5639fd25ed27ebe0c0f3a8e169eec41b3f0ae5))
* harden OAuth refresh, member sign-in and webhook delivery ([f0ed67c](https://github.com/NYT87/gori/commit/f0ed67c6dfa0a85306af65ae622fd1ae2b392fbc))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^1.1.0 to ^2.0.0
    * @gorihq/integrations bumped from ^1.1.0 to ^1.2.0
    * @gorihq/storage bumped from ^1.0.0 to ^2.0.0

## [1.0.1](https://github.com/NYT87/gori/compare/worker-v1.0.0...worker-v1.0.1) (2026-12-09)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @gorihq/core bumped from ^1.0.0 to ^1.1.0
    * @gorihq/integrations bumped from ^1.0.0 to ^1.1.0
