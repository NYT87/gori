# @gorihq/core

Gori core: the portable HTTP handler, the MCP server (`/mcp`), the integration contract and tool catalog, OAuth connections,
write approvals and the admin and member APIs. Web APIs only, so the same code runs on Node and Cloudflare Workers. Storage
comes from [`@gorihq/storage`](https://www.npmjs.com/package/@gorihq/storage); the built-in integrations from
[`@gorihq/integrations`](https://www.npmjs.com/package/@gorihq/integrations).

```sh
npm install @gorihq/core @gorihq/storage @gorihq/integrations
```

```js
import { createHandler } from '@gorihq/core/handler';
import builtIn from '@gorihq/integrations';

const handler = createHandler(env, { store, integrations: builtIn });   // (request, context) => Response
```

The integration contract is versioned: `CONTRACT` from `@gorihq/core/catalog` is the contract major this core supports, and an
integration that declares another (`contract: 2`) is refused at startup. Most deployments run the ready-made Node server or
Worker from the repository instead of calling the handler directly.

Part of [Gori](https://github.com/NYT87/gori) (Apache-2.0). Documentation: [development guide](https://github.com/NYT87/gori/blob/main/docs/development.md),
[writing an integration](https://github.com/NYT87/gori/blob/main/docs/integrations.md), [HTTP API](https://github.com/NYT87/gori/blob/main/docs/api.md).
