# @gorihq/integration-coupang

A read-only [Gori](https://github.com/NYT87/gori) integration for Coupang (Wing): orders, order detail, products, product inquiries and call center inquiries, on the seller's own Open API key. Node or Docker only, on a fixed outbound IP address registered in Wing; never for a Cloudflare Worker.

```sh
npm install @gorihq/integration-coupang
```

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import coupang from '@gorihq/integration-coupang';

export default {
  integrations: [...builtIn, { integration: coupang, access: 'private' }],
};
```

Setup (the key, the registered IP, personal data, errors): [the setup guide](../../docs/integrations/coupang.md).
