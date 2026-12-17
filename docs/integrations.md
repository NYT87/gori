# Writing an integration

An integration adds a provider's tools to Gori. It is one JavaScript object, exported by default from its own module, and a
deployment lists it in its startup config, `gori.config.js`. The object's fields are described in the
[development guide](development.md#adding-an-integration) and, in full, in the header of `packages/core/src/catalog.js`.

Built-in integrations live in `packages/integrations`. Anyone can publish another one as its own npm package, with the keyword
`gori-integration`, written and tested with [`@gorihq/integration-kit`](../packages/integration-kit/README.md).

## The rules

- **Web APIs only.** The Worker runs integrations too, so no `node:` modules or Node built-ins. The kit's `checkWebOnly` checks it.
- **Stable errors.** Map provider failures to stable snake_case codes (`provider_error`, `provider_unavailable`, `not_found`, ...)
  and never forward a provider's response body to clients.
- **No tables.** An integration has no tables or migrations of its own. Credentials are stored only through core's connections
  and saved keys; a token exchanged for a saved key is kept in core's [token cache](#a-key-exchanged-for-a-short-lived-token).
- **Narrow handles.** `run` receives only the validated input, a `fetch`, and its own connection's token (OAuth) or saved key's
  secrets and token cache (key kinds). Never the store, the environment or other connections. Never store or cache a provider's response.

## Kinds

`kind` says what credential an integration's tools run with:

- `oauth`: a connected account; core hands `run` its `token`.
- `platform_key`: the operator may enter one key for every workspace; a workspace uses it or its own.
- `own_key_only`: every workspace enters its own key.
- `keyless`: a public service with no key or account (the built-in `law`, 법제처's MCP server, and `hwp`, which reads HWPX documents with its own parser). It takes neither `credentials` nor
  `oauth`, its tools get no `connection` input, and `run` receives only `{ input, fetch }`. Access is `public` or `private` in
  `gori.config.js` like any other integration, and its calls count toward the per-minute rate limit and the monthly quota. A
  keyless integration that fronts a remote MCP server can call it with `callRemoteTool` from `@gorihq/core/mcp-client` (the client
  custom MCP servers use) and ship a static snapshot of the server's tools, so the catalog never depends on the network.

## A key exchanged for a short-lived token

Some `own_key_only` and `platform_key` providers trade the saved key for an access token that lasts hours and must be reused, not issued per call (KIS: a token lasts about a day, one key may issue about one a minute, and each issue notifies the owner). Module memory is not enough: every Worker isolate and every Node process would issue its own. For a call made with a saved key, `run` gets `tokens`, a handle to one encrypted token per saved key, shared by every process and isolate:

```js
async run({ input, secrets, fetch, tokens }) {
  const issue = async ({ signal }) => {
    // Call the provider's token endpoint; return { token, expires } (expires in epoch milliseconds, minus a safety margin).
    return { token: body.access_token, expires: Date.now() + body.expires_in * 1000 - 60000 };
  };
  const token = tokens ? await tokens.issue(issue) : (await issue()).token;
  // ... call the provider with `token`; if it refuses the token, `await tokens?.drop(token)` and retry once.
}
```

- `tokens.issue(issue)` returns the cached token, or calls `issue` and caches what it returns. Only one caller issues at a time (a 30 second lease in the store); concurrent callers, in this process or another, wait and read that caller's token instead of issuing their own. `issue` gets an `AbortSignal` and is cut off before its lease runs out (with a margin of two seconds), and the whole call (waiting included) ends after 45 seconds, both by throwing `{ status: 502, error: 'provider_unavailable', providerAttempts: 0 }`. If `issue` throws, the error reaches its caller only and the next waiter tries. Return the thrown plain-object outcomes as the tool result, but let a thrown `Error` (a storage failure) propagate: core reports it without its details.
- `tokens.get()` reads the cached token (or `null`); `tokens.drop(token)` forgets a token the provider refused, unless a newer one is already stored, so several calls refused together cause one new issue.
- The token is encrypted with the `GORI_ENCRYPTION_KEYS` key ring like the saved key, and is never logged or returned to clients. It is bound to the saved key's secrets as they were when the call resolved them: replacing the secrets (or deleting the key) drops the token, and a call still holding the old secrets can neither read, issue nor store one. Renaming keeps it.
- `tokens` is `undefined` when there is no saved key to hang a token on (the operator's or a platform key), so fall back to issuing per call.
- Use it only for a key-for-token exchange. OAuth integrations already keep their tokens on the connection, and a provider response must still never be cached.

## A provider whose URLs depend on one value

Most OAuth providers have fixed URLs. Cafe24's are per shop (`https://{mall_id}.cafe24api.com/api/v2/oauth/token`), so the person's
shop id must be known before the redirect. An `oauth` provider can declare it:

```js
oauth: {
  authUrl: 'https://{shop}.cafe24api.com/api/v2/oauth/authorize',
  tokenUrl: 'https://{shop}.cafe24api.com/api/v2/oauth/token',
  style: 'cafe24',
  shop: { pattern: '^[a-z0-9]{2,30}$', label: { en: 'Cafe24 mall ID', ko: '카페24 쇼핑몰 ID' } },
  // ...
}
```

- A provider with a `shop` must use `style: 'cafe24'`; startup refuses any other style, because the account (the shop) is read from the token answer by that style. The style also marks the refresh token as rotating: a caller whose refresh is refused waits a second and uses the tokens a concurrent caller saved before marking the connection as needing reconnecting.
- `{shop}` may appear only as the first label of the host of `authUrl` and `tokenUrl`, and `shop.pattern` must be an anchored regular
  expression; startup refuses anything else. A provider with a `shop` takes no `revokeUrl` or `userinfoUrl` (they are fixed URLs).
- `POST /v1/connections/start` then needs `shop` (and refuses it for any other provider). Core accepts it only as a DNS label of
  lower-case letters, digits and hyphens (never a dot) that also matches `pattern`, so it cannot leave the provider's domain.
- The shop rides in the OAuth `state` (`<random>.<shop>`, stored only as a hash) from the redirect to the callback, so no storage
  column is added. The connection's account (`account_ref`) is the shop, which the token response must name (the built-in `cafe24` style
  reads `mall_id`); a refresh and every tool call build the host from it.
- `run` receives it as `account` next to `token`. Build the host from it and check it again; never trust it as a URL.
- A shop provider cannot verify an approval sign-in (it would need the shop in that flow), so give it read tools or leave approval off.

## A summary for the person who approves

A write that waits for approval shows the person the tool, the account and the exact input. A tool may add an optional `review(input)` that returns a short readable summary for the same screens (the member dialog and the account owner's page), shown above the input:

```js
review: input => [
  { label: { en: 'Recipient', ko: '수신자' }, value: input.to },
  { label: { en: 'Message text', ko: '메시지 내용' }, value: input.text },
],
```

- It gets what `parse` returned, the value `run` receives (never `connection`), and returns an array of `{ label: { en, ko }, value }` with every label and value a string. It is a pure, synchronous function: no secrets, no `fetch`, no options. Show only what the input holds; do not add facts of your own.
- Core checks the result. At most 64 rows, a label of at most 80 characters in each language, and a value of at most 2,000 characters: a longer value is cut and ends with `… [cut]`. More than 64 rows gives no summary at all, so put a long list (invoice lines) into one value. A `review` that throws, returns something else or is given an input it cannot parse is logged by error name only and yields no summary; it never blocks opening, approving or denying.
- The exact input is always shown too, labelled as what will run. The summary is an aid, never a replacement, so a person is never asked to approve a summary alone. Every value is plain text (escaped on both screens).
- It is built from the stored input when the approval is opened, and only while it is pending. Nothing is stored for it. It is not part of the tool listings (`GET /v1/tools`, MCP `tools/list`), and `GET /v1/dashboard/workspaces/{id}/approvals/{approvalId}` returns it as `summary`. Custom MCP tools have none.
- It is optional and a non-function is refused at startup; the contract version stays 1, so integrations without it work unchanged.

## Contract versions

`CONTRACT` (exported by `@gorihq/core/catalog` and by the kit) is the major version of the integration contract the installed
core supports; Gori 1.0.0 supports contract `1`. An integration declares the major it was written for with `contract: 1`, and core
refuses at startup an integration that declares another one:

```text
TypeError: Integration acme: written for integration contract 2; this core supports contract 1
```

An integration that declares no `contract` is taken as written for the current one. An integration package also names the core
releases it supports in `peerDependencies` (`"@gorihq/core": "^1.0.0"`). A breaking change to the contract raises `CONTRACT` and is
a major version of `@gorihq/core`.

## The kit

`@gorihq/integration-kit` has no runtime dependencies besides its peer, `@gorihq/core`, and reuses core's own startup checks:

- `defineIntegration(integration)` checks the integration when its module loads and returns it unchanged; `checkIntegration` runs
  the same checks. `CONTRACT` is re-exported.
- `@gorihq/integration-kit/test` adds `fakeFetch(handler)`, a `fetch` that records each request in `fetch.calls`, and
  `checkWebOnly(url)`, which fails when the module or a module it imports by a relative path imports a Node built-in.

Its [README](../packages/integration-kit/README.md) has a complete minimal integration, its test, and how to list it. To start a new
integration, use the [starter template repository](https://github.com/NYT87/gori-integration-template): one read tool, its tests and CI.

## An integration for Node only

An integration that needs a fixed outbound IP address, or a dependency that does not run on a Worker, belongs in its own package that only Node operators list. [`@gorihq/integration-naver-commerce`](integrations/naver_commerce.md) is one: it depends on `bcryptjs` and Naver accepts calls only from registered IPv4 addresses. [`@gorihq/integration-coupang`](integrations/coupang.md) is another: Coupang accepts calls only from the IP addresses the seller registers in Wing. When the provider refuses the server's address, answer `403 provider_ip_blocked`.

## Listing it

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import acme from 'gori-integration-acme';      // from npm
import mine from './integrations/mine.js';     // local

export default {
  integrations: [...builtIn, { integration: acme, access: 'private' }, mine],
};
```

Node reads the file at startup, the Docker image reads `/app/gori.config.js` (mount your own), and Wrangler bundles it into the
Worker, so redeploy after a change. See [Configuration](configuration.md#startup-config-goriconfigjs) for `access` and
`defaultAccess`.

Packages with the `gori-integration` keyword are listed on the website's community page. The list is `apps/docs-site/community.json`,
checked in so the site build makes no network call; a maintainer refreshes it with `npm run refresh-community -w @gorihq/docs-site`
(it keeps the `verified` mark and Korean description, which only reviewers set). A reviewer sets `verified` to the version Gori reviewed, and the page shows that version.

## Trust model

Integration code runs inside Gori. It sees the tokens, inputs and results of every call it handles, and JavaScript cannot be
reliably sandboxed in the same process. Installing an integration is therefore like adding an npm dependency: you trust its author.

- The narrow handles above limit accidents, not malicious code.
- List an integration you have not reviewed as `private` first, read it, then open it.
- For code that should not run in-process, use a custom MCP server instead: an outside service runs as a remote MCP server, needs
  no contract, and is added per workspace in the dashboard (see [Custom MCP servers](custom-mcp.md)).
