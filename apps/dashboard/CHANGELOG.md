# Changelog

## [1.4.0](https://github.com/NYT87/gori/compare/dashboard-v1.3.0...dashboard-v1.4.0) (2026-12-16)


### Features

* post the approval link to Slack, Discord or Telegram ([ae38737](https://github.com/NYT87/gori/commit/ae38737f4b5ed17a4dad40c84e19892f4e712780))
* post the approval link to Slack, Discord or Telegram ([1eb06ba](https://github.com/NYT87/gori/commit/1eb06bafc6e2bb7fb9de6ba0372cf12c83ba5037)), refs [#49](https://github.com/NYT87/gori/issues/49)
* show a readable summary of a held write on the approval screens ([01dbbf2](https://github.com/NYT87/gori/commit/01dbbf2917dce1c35ee35ba9d5f6de187f1df859))
* show a readable summary of a held write on the approval screens ([33f43ce](https://github.com/NYT87/gori/commit/33f43ce67ff9ae42127149b83e8146a5ce5078cf)), refs [#117](https://github.com/NYT87/gori/issues/117)

## [1.3.0](https://github.com/NYT87/gori/compare/dashboard-v1.2.0...dashboard-v1.3.0) (2026-12-11)


### Features

* add Cafe24 integration for orders and products (reads) ([83299eb](https://github.com/NYT87/gori/commit/83299eb4f6e2554b818b822f67545de4a872f42f))
* add Cafe24 integration for orders and products (reads) ([a259e3a](https://github.com/NYT87/gori/commit/a259e3af87f01192ab2645e962007fffe4a9e721)), closes [#72](https://github.com/NYT87/gori/issues/72)
* add Google Calendar and Google Drive integrations ([1920cec](https://github.com/NYT87/gori/commit/1920cec7ea7aefc531bfce30965c3cc8725eb16b))
* add Solapi SMS and Alimtalk tools ([bb45bc5](https://github.com/NYT87/gori/commit/bb45bc5dce589b5e664480658253ed200a91926e))
* add Solapi SMS and Alimtalk tools ([3e25ec1](https://github.com/NYT87/gori/commit/3e25ec11f36fadb4948bbd90a7182550e9874605)), closes [#5](https://github.com/NYT87/gori/issues/5)
* add the Korean law (법제처) MCP as a keyless integration ([1398ed3](https://github.com/NYT87/gori/commit/1398ed328bbcde6ed755642f1cf052865920c384))
* add the Korean law (법제처) MCP as a keyless integration ([9e1dd9e](https://github.com/NYT87/gori/commit/9e1dd9e5a51f0bb048bf1552339ebebd1b5984c6))
* **dashboard:** link each integration and custom MCP to its setup guide ([6ae2f70](https://github.com/NYT87/gori/commit/6ae2f70e8baa8d3f3cbe161fb62c0a1ac67b1276))
* **dashboard:** link each integration and custom MCP to its setup guide ([07623c6](https://github.com/NYT87/gori/commit/07623c64995b3a4d2a07d4af8cb4995c3f072d0e))
* **integrations:** add Google Calendar and Google Drive integrations ([c212f07](https://github.com/NYT87/gori/commit/c212f0762b771e1662e17dfecde255a8e6512d79))
* optional self sign-up with GORI_SIGNUP ([04c4688](https://github.com/NYT87/gori/commit/04c4688a5e6842dab0bd03ed6ded3c7195e19403))
* optional self sign-up with GORI_SIGNUP ([#68](https://github.com/NYT87/gori/issues/68)) ([dca7e2e](https://github.com/NYT87/gori/commit/dca7e2ec39194c3536275aca28a4181a12da6562))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([644e553](https://github.com/NYT87/gori/commit/644e553e0d34112ea40d19a290e4b40affe87b50))
* **popbill:** add tax invoice lookups and 홈택스 collection (reads only) ([187cfc5](https://github.com/NYT87/gori/commit/187cfc559893cef449fff2f774f07a02a40477a9)), closes [#92](https://github.com/NYT87/gori/issues/92)
* send a new user with no workspace straight to Create workspace ([#68](https://github.com/NYT87/gori/issues/68)) ([d5ebe44](https://github.com/NYT87/gori/commit/d5ebe4476b22ab21758454e7597ac00af865b456))
* workspace owners, and let a signed-in member create a workspace ([75350b0](https://github.com/NYT87/gori/commit/75350b0c1fa0521c0288fc675c09c8507bf048d4))
* workspace owners, and let a signed-in member create a workspace ([#67](https://github.com/NYT87/gori/issues/67)) ([98613db](https://github.com/NYT87/gori/commit/98613db45569f009b5138ed6e3be4c2dd0364161))


### Bug Fixes

* **dashboard:** link each custom MCP server page to the guide ([a4f2dd8](https://github.com/NYT87/gori/commit/a4f2dd8edb88476e6d598c978496e882410ca2ec))
* guard billed Popbill collections, Solapi retries and member workspaces ([61cd455](https://github.com/NYT87/gori/commit/61cd455d3f6eee2d0dc1d13fb4f99d9af661cbd5))
* guard billed Popbill collections, Solapi retries and member workspaces ([5aab70d](https://github.com/NYT87/gori/commit/5aab70d565a8568546e42eb9dbf52acfc3ab75e2))
* map law server error codes, skip the handshake, and cover keyless in dashboards and MCP instructions ([6b7da2e](https://github.com/NYT87/gori/commit/6b7da2ee5ede039ee6c53fd8cb38b19a65f6ed59))

## [1.2.0](https://github.com/NYT87/gori/compare/dashboard-v1.1.0...dashboard-v1.2.0) (2026-12-10)


### Features

* **dashboard:** choose permissions per connection; app scopes as a limit ([cc44604](https://github.com/NYT87/gori/commit/cc446041dfa0c6cfcc5d39f9148f8aa16472ca77))
* **dashboard:** list trigger instances and turn them off and on ([2ee76c3](https://github.com/NYT87/gori/commit/2ee76c3429fa0198a6d03c75110f27bfdb15a107))
* **dashboard:** list trigger instances and turn them off and on ([a16d187](https://github.com/NYT87/gori/commit/a16d187be316a6bc40d849baf395277bdbde147f)), closes [#13](https://github.com/NYT87/gori/issues/13)
* **members:** limit a workspace's members to 50 invites a day ([67d4bb5](https://github.com/NYT87/gori/commit/67d4bb508074b8b1552b18f82151b4c223e27669))
* poll triggers, starting with OpenDART new disclosures ([f02910e](https://github.com/NYT87/gori/commit/f02910e3953e6e7a551f2f56290109d4f60886d6)), closes [#13](https://github.com/NYT87/gori/issues/13)
* tell people when a write waits for approval ([ac19a8d](https://github.com/NYT87/gori/commit/ac19a8d784c2d37996c8016af92bf6143e599aa9))
* tell people when a write waits for approval ([fb5aa9f](https://github.com/NYT87/gori/commit/fb5aa9fe7f50c148bbc7582868bf7299e8594734)), closes [#48](https://github.com/NYT87/gori/issues/48)


### Bug Fixes

* audit findings 6 to 20 (docs, storage, OAuth, integrations, invite limit) ([06e81f8](https://github.com/NYT87/gori/commit/06e81f8f6fa370a1b92a6bb362207534bdcdaff7))
* **dashboard:** pad the "Use these tools from your agent" card ([da25d68](https://github.com/NYT87/gori/commit/da25d6818b5f1a925fdf6f95db5f5dbcff68cfb9))
* **dashboard:** pad the "Use these tools from your agent" card ([5b1a5b4](https://github.com/NYT87/gori/commit/5b1a5b4cc2165756bda5685961f78df0eb38416e)), closes [#21](https://github.com/NYT87/gori/issues/21)
* **dashboard:** reconnect after an app removal falls back to the key source ([22a1d77](https://github.com/NYT87/gori/commit/22a1d771f3f6ec77782a467675f31a007ae70f60))
* **dashboard:** reconnect with the connection's own OAuth app ([9255038](https://github.com/NYT87/gori/commit/925503878e57450576f814ea6c68887b3e425d63))
* harden OAuth refresh, member sign-in and webhook delivery ([3b5639f](https://github.com/NYT87/gori/commit/3b5639fd25ed27ebe0c0f3a8e169eec41b3f0ae5))
* harden OAuth refresh, member sign-in and webhook delivery ([f0ed67c](https://github.com/NYT87/gori/commit/f0ed67c6dfa0a85306af65ae622fd1ae2b392fbc))
* lower custom MCP url and api_key limits to fit the body cap ([b49e212](https://github.com/NYT87/gori/commit/b49e212ce69f0537c815d1b79959517b1074da0e))
* lower custom MCP url and api_key limits to fit the body cap ([c20a0c0](https://github.com/NYT87/gori/commit/c20a0c0829623ddb24d01152560733cfbb20918a)), closes [#42](https://github.com/NYT87/gori/issues/42)

## [1.1.0](https://github.com/NYT87/gori/compare/dashboard-v1.0.0...dashboard-v1.1.0) (2026-12-09)


### Features

* **dashboard:** move the webhook to its own tab ([4b4cc60](https://github.com/NYT87/gori/commit/4b4cc600cd0ab1c1ce9497130df0ffecd92b7aac))
* **dashboard:** move the webhook to its own tab ([698cea8](https://github.com/NYT87/gori/commit/698cea839783cc5d056ad984ce1b70afb31e35d2))


### Bug Fixes

* **dashboard:** drop the duplicate Integrations heading on the operator's tab ([90d81db](https://github.com/NYT87/gori/commit/90d81db0954c0b9495692a3698f03cf9f42920ca))
* **dashboard:** drop the duplicate Integrations heading on the operator's tab ([c998822](https://github.com/NYT87/gori/commit/c998822afe6f54628b41b8f106e37fd99c3cd0a1))
