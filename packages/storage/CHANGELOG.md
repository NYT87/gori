# Changelog

## [2.1.0](https://github.com/NYT87/gori/compare/storage-v2.0.0...storage-v2.1.0) (2026-12-11)


### Features

* **core:** add a shared, encrypted provider token cache ([71b6184](https://github.com/NYT87/gori/commit/71b61841ba366f3a987fe77f273c479d9e71c32f))
* **core:** add a shared, encrypted provider token cache ([bf65c33](https://github.com/NYT87/gori/commit/bf65c337e93a0583d3525de58307d787130bd6bd)), closes [#81](https://github.com/NYT87/gori/issues/81)
* workspace owners, and let a signed-in member create a workspace ([75350b0](https://github.com/NYT87/gori/commit/75350b0c1fa0521c0288fc675c09c8507bf048d4))
* workspace owners, and let a signed-in member create a workspace ([#67](https://github.com/NYT87/gori/issues/67)) ([98613db](https://github.com/NYT87/gori/commit/98613db45569f009b5138ed6e3be4c2dd0364161))


### Bug Fixes

* **core:** clean up late claims, cap issues to the lease, report skipped rotations ([f0d199b](https://github.com/NYT87/gori/commit/f0d199b52ea2c05a07cbd60f230ff76bb967af0f))
* **core:** close the remaining token cache races ([06582c4](https://github.com/NYT87/gori/commit/06582c4794a938217ecb5322b8bece0866a22398))
* **core:** make the token cache safe across key replacement and slow issues ([114661d](https://github.com/NYT87/gori/commit/114661d273caa8896c184d5012a693ced7c9a39f))
* keep a member's workspace creates under the cap and leave none behind ([f4c970d](https://github.com/NYT87/gori/commit/f4c970d75e8869fed3c664e3b3d71309edb33353))

## [2.0.0](https://github.com/NYT87/gori/compare/storage-v1.0.0...storage-v2.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* **core:** connection API by integration with per-connection scopes
* **storage:** store the integration on OAuth connections and states

### Features

* **core:** connection API by integration with per-connection scopes ([b990104](https://github.com/NYT87/gori/commit/b990104cd0e880014647a5e1e1aa5f510cc1cf9a))
* **core:** resolve a tool's connection within its integration ([33f5f63](https://github.com/NYT87/gori/commit/33f5f630382053eb1e14e1c3475ce2ba74fc626b))
* **dashboard:** list trigger instances and turn them off and on ([2ee76c3](https://github.com/NYT87/gori/commit/2ee76c3429fa0198a6d03c75110f27bfdb15a107))
* manage trigger instances over the API ([a0213d2](https://github.com/NYT87/gori/commit/a0213d203c92750923566c68d9b188c75c4d2f08)), closes [#13](https://github.com/NYT87/gori/issues/13)
* poll triggers, starting with OpenDART new disclosures ([f02910e](https://github.com/NYT87/gori/commit/f02910e3953e6e7a551f2f56290109d4f60886d6)), closes [#13](https://github.com/NYT87/gori/issues/13)
* **storage:** export the store's input helpers for store extensions ([ca206e5](https://github.com/NYT87/gori/commit/ca206e5762766c9c876e8a38ad48fae0aace9530))
* **storage:** export the store's input helpers for store extensions ([5995fe1](https://github.com/NYT87/gori/commit/5995fe160ff7f0803bc2945003bc96f268fdb1a2)), closes [#50](https://github.com/NYT87/gori/issues/50)
* **storage:** store the integration on OAuth connections and states ([22fec9e](https://github.com/NYT87/gori/commit/22fec9e496b34e1a29d242d0c2f39c8f7098a474))


### Bug Fixes

* address review of the audit fixes ([cba315c](https://github.com/NYT87/gori/commit/cba315cb083fb372eb479f71c2ce61f4400c5756))
* apply the small cleanups from the repo audit ([9ccf766](https://github.com/NYT87/gori/commit/9ccf76636295cd418f9bc7299e8fc0ed78d1c8a5))
* apply the small cleanups from the repo audit ([f4107a0](https://github.com/NYT87/gori/commit/f4107a0eb0fcc70358f80404bba797c07b0774f9)), closes [#43](https://github.com/NYT87/gori/issues/43)
* audit findings 6 to 20 (docs, storage, OAuth, integrations, invite limit) ([06e81f8](https://github.com/NYT87/gori/commit/06e81f8f6fa370a1b92a6bb362207534bdcdaff7))
* harden OAuth refresh, member sign-in and webhook delivery ([3b5639f](https://github.com/NYT87/gori/commit/3b5639fd25ed27ebe0c0f3a8e169eec41b3f0ae5))
* harden OAuth refresh, member sign-in and webhook delivery ([f0ed67c](https://github.com/NYT87/gori/commit/f0ed67c6dfa0a85306af65ae622fd1ae2b392fbc))
* keep no hash of a sign-in code, and share the admin and dashboard routing ([65fde71](https://github.com/NYT87/gori/commit/65fde714be2c08277ba260175be24d7fe172e2a1))
* **storage:** a sign-in code sealed with a removed key is a wrong code, not a 500 ([5c2d163](https://github.com/NYT87/gori/commit/5c2d1630c61f0f197f38cf661043af82586a6711))
* **storage:** compare a sign-in code by decrypting it, and keep no hash of it ([0140639](https://github.com/NYT87/gori/commit/01406392da3bbd64a6e25fad84755c4f2035cecb))
* **storage:** guard a stale trigger poll, accept an invite in one statement, cap usage groups ([b94aa57](https://github.com/NYT87/gori/commit/b94aa57593b4d9a3ae355ca438295b899bdc302c))


### Performance Improvements

* **storage:** index pending approvals by expiry ([946be15](https://github.com/NYT87/gori/commit/946be15c5fedb6f1d4b6314565002581142564bb))
* **storage:** index pending approvals by expiry ([949a7da](https://github.com/NYT87/gori/commit/949a7da3df3a3805b9c5a745895663d6d831d5fc))
* **storage:** use synchronous NORMAL with SQLite WAL ([8aff00a](https://github.com/NYT87/gori/commit/8aff00a7cf80a6b58a3629bad7c4983bd8a8905b))
