# @gorihq/integration-naver-commerce

A read-only [Gori](https://github.com/NYT87/gori) integration for Naver Commerce (SmartStore): orders, order detail, customer inquiries and product Q&As, on the seller's own 내스토어 application. Node or Docker only, on a fixed IPv4 address registered with Naver; never for a Cloudflare Worker.

```sh
npm install @gorihq/integration-naver-commerce
```

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import naverCommerce from '@gorihq/integration-naver-commerce';

export default {
  integrations: [...builtIn, { integration: naverCommerce, access: 'private' }],
};
```

Setup (the application, the API호출 IP, personal data, errors): [the setup guide](../../docs/integrations/naver_commerce.md).
