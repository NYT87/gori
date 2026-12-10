# Changelog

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
