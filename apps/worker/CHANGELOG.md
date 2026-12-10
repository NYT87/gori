# Changelog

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
