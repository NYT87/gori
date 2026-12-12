# @gorihq/integrations

Gori's built-in integrations: Kakao Search, OpenDART, data.go.kr, NTS business status, KRX, Bank of Korea ECOS, Delivery Tracker, Korea Investment & Securities, Gmail, YouTube, Google Calendar, Google Drive, Instagram, Kakao, Naver, Solapi and Popbill, one module each, written to
Gori's integration contract (`contract: 1`). Web APIs only, so they run on Node and Cloudflare Workers.

```sh
npm install @gorihq/integrations @gorihq/core
```

`@gorihq/core` is a peer dependency (`^1.0.0`). List them in a deployment's `gori.config.js`, all or some:

```js
import builtIn, { kakaoSearch, dart } from '@gorihq/integrations';

export default { integrations: builtIn };            // or: [kakaoSearch, { integration: dart, access: 'private' }]
```

Part of [Gori](https://github.com/NYT87/gori) (Apache-2.0). The tools are documented in the
[HTTP API reference](https://github.com/NYT87/gori/blob/main/docs/api.md); writing your own integration is in
[docs/integrations.md](https://github.com/NYT87/gori/blob/main/docs/integrations.md).
