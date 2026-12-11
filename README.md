# Gori (고리)

![Gori 고리 — Korean services. Connected to your agents. AI 에이전트를 현실 세계와 잇는 고리.](docs/assets/banners/readme-banner.png)

**Korean services. Connected to your agents.**

[Docs](docs/) · [Connecting agents](docs/agents.md) · [API](docs/api.md) · [Writing an integration](docs/integrations.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/NYT87/gori)

_The integration loop for autonomous agents._

## Why Gori?

In Korean, **고리** (_go-ree_) means a ring or a link: a small piece that connects things into something larger. It is an everyday word with a familiar shape in software—hooks that catch events, chains of tools, and agents that observe, act, and loop again.

Gori takes its name from that connection. An agent can decide what to do, but carrying out that decision means reaching real services: finding a place through Kakao, adding an event to a Naver calendar, or eventually working with the tools a Korean business uses every day. Each integration is another link between intent and action.

The idea is simple: developers should be able to assemble those links and run them on infrastructure they control. Korean services are the starting point; an English-first interface with Korean localization makes the platform approachable to developers working across languages.

> AI 에이전트를 현실 세계와 잇는 고리.  
> A link between AI agents and the real world.

## What is Gori?

The tool layer for AI agents that need Korean services. Gori exposes Naver, Kakao, and more as typed tools with JSON Schemas and stable error codes, so an agent can discover and call them directly; the same HTTP API also works without an agent. Agents connect through an MCP server (`/mcp`) or tool calling over HTTP (see [Connecting agents](docs/agents.md)). Self-hosting first, with an English-first operator dashboard (Korean supported). A future managed SaaS offering will use the same integration core.

## Product direction

Gori is an open-source platform that developers can deploy on their own Cloudflare account or Docker infrastructure. The shared core will include integrations, connections, API keys, usage reporting, and the dashboard. Hosted subscriptions and billing will remain optional modules; self-hosted deployments will not require a Gori cloud account.

Execution, usage metering, quota policy, and billing have separate responsibilities, initially within one application. See [the architecture](docs/architecture.md) for the boundaries and roadmap. The repository is licensed under the [Apache License 2.0](LICENSE).

## Core, Vault, and Hub

The planned platform has three complementary capabilities, delivered together as a self-hostable application rather than three required services:

| Module         | Purpose                                                                                         | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Gori Core**  | Discover tools, validate inputs, authorize execution, and call provider APIs.                   | Initial runtime implemented in `packages/core`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Gori Vault** | Manage encrypted credentials and OAuth connections, including refresh and revocation.           | Per-workspace provider keys (several labelled keys per provider, picked per call with `connection`) and OAuth connections (several accounts per workspace, each connection belonging to one integration with its own permissions within its OAuth app's; Google accounts connected to Gmail and to YouTube separately (YouTube writes cost 50 quota units each; use the workspace's own Google app), Instagram Business and Creator accounts with Instagram read, publishing and comment tools, and Kakao and Naver Login accounts with profile, KakaoTalk calendar, messages and friends, and Naver calendar tools) are stored encrypted (Node deployments), with provider apps configured in the dashboard; token refresh is automatic and connections can be revoked. |
| **Gori Hub**   | Organize versioned connectors, tool schemas, setup instructions, and compatibility information. | Planned; two tool definitions currently live in the core.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Usage reporting and configurable quotas belong in the shared platform. Future SaaS billing will consume usage records through an optional module, keeping payment services out of connector execution.

## Current scope

An initial API with Kakao place search, OpenDART disclosures, financial statements, dividends, people and shareholdings, data.go.kr (공공데이터포털) company outlines and apartment sale prices, NTS business registration status and verification, KRX daily stock, index and ETF prices (from data.go.kr, published the next business day), Korean laws, ordinances and court precedents from 법제처 (no key needed), Bank of Korea ECOS economic statistics, read-only 한국투자증권 (KIS) quotes and account data (balance, buying power, order history; no orders), and Kakao and Naver Login account tools (profile, friends, calendar reads; KakaoTalk message, Kakao calendar and Naver calendar writes), and Cafe24 shop order and product reads (one connection per shop). Shared Web Fetch code runs in Cloudflare Workers and a standalone Node Docker container. No build step; npm workspaces link the shared core. PostgreSQL support uses the `pg` driver, a locked dependency of the Node server.

This is a foundation: a typed SDK and billing are not implemented; workspace members (signing in with an emailed code to their own dashboard), OAuth connections (Google: Gmail with write tools (send, forward, drafts, labels, trash) and YouTube with write tools (playlists, videos, comments); Instagram: reads, publishing and comment moderation (publishing needs Meta app review); Kakao and Naver Login, with read tools and a few write tools: KakaoTalk messages, Kakao and Naver calendar events) and limits (a monthly call quota per workspace, set in the dashboard or by an environment default, and per-minute provider limits) are. Built-in write tools can be held for the account owner's approval (a fresh provider sign-in in their own browser) before they run. They run at once by default: turn approval on per tool or per workspace in the dashboard, or for the whole instance with `GORI_APPROVAL_DEFAULT=required`; see [Write approvals](docs/operations.md#write-approvals). Agents and IDEs connect over MCP (`/mcp`, stateless Streamable HTTP) with the same keys as the HTTP API. Each workspace can have one signed webhook (Standard Webhooks) for connection and approval events, delivered with retries by a background job that runs every minute (see [Webhooks](docs/api.md#webhooks)). Where the Custom MCP integration is public (the default), a workspace's admins and members can also add its own remote MCP servers (no authentication, an API key, or OAuth with dynamic client registration, where each user connects their own account) in the dashboard, and their tools appear next to the built-in ones (see [Custom MCP servers](docs/api.md#custom-mcp-servers)). Storage is required (SQLite or PostgreSQL on Node/Docker, D1 on Cloudflare): `gori.config.js` lists the integrations and makes each public or private, an admin enters platform keys in the dashboard, workspace API keys authenticate requests (optionally limited to chosen tools and given an expiry), each workspace has its own encrypted provider credentials, and an operator dashboard and admin API manage them.

## Local development

Requires Node.js 24 or later.

```sh
npm ci
cp .env.example .env
mkdir -p data
# Set GORI_API_KEY and GORI_ADMIN_KEY (each at least 32 characters: openssl rand -hex 32) and
# GORI_ENCRYPTION_KEYS (npm run admin -- encryption-key generate) in .env. It already uses SQLite in ./data.
npm run dev
npm test
npm run check
```

Then open `http://localhost:3000/admin/`, sign in with `GORI_ADMIN_KEY`, and on the **Integrations** page enter an integration's platform key. Which integrations run, and whether each is `public` (every workspace, the default) or `private`, is set in [`gori.config.js`](docs/configuration.md#startup-config-goriconfigjs); provider keys are never read from the environment. Use your Kakao application's REST API key for Kakao Search; enable the Local API in the Kakao console. OpenDART, data.go.kr, KRX, ECOS and KIS have no platform key: each workspace enters its own, because OpenDART's terms forbid sharing a key, the KRX data on data.go.kr may not be provided to third parties, and a KIS key is tied to a brokerage account.

```sh
curl http://localhost:3000/health
curl http://localhost:3000/v1/tools -H "Authorization: Bearer $GORI_API_KEY"
curl http://localhost:3000/v1/tools/kakao_search.search_places/execute \
  -H "Authorization: Bearer $GORI_API_KEY" \
  -H 'Content-Type: application/json' -d '{"query":"성수 카페"}'
```

These examples assume `GORI_API_KEY` is also set in your shell. Execution returns `{ "data": <provider JSON> }`. Errors return `{ "error": <code> }`. The catalog includes JSON input schemas and Korean descriptions.

## Deployment

Run Gori with Docker, Docker Compose and PostgreSQL, or on Cloudflare Workers (the button above deploys it in a few clicks). The steps, the operator CLI, the dashboards, and how to update a deployment are in [Deployment](docs/deployment.md).

## Structure and development

- `packages/storage/` (`@gorihq/storage`): workspace and hashed API-key persistence, shared migrations, SQLite, D1, and PostgreSQL adapters. See [storage setup and limitations](packages/storage/README.md).
- `packages/core/` (`@gorihq/core`): shared HTTP API, the integration contract and tool catalog, and tool execution; tests live in `test/` within this package.
- `packages/integrations/` (`@gorihq/integrations`): the built-in integrations (Kakao Search, OpenDART, data.go.kr, NTS business status, KRX, Korean law (법제처), Bank of Korea ECOS, KIS, Gmail, YouTube, Instagram, Kakao, Naver, Cafe24, Solapi), one folder each.
- `packages/integration-kit/` (`@gorihq/integration-kit`): the kit for writing an integration in its own package: core's contract checks, a fake `fetch` and a Web-APIs-only check. See [writing an integration](docs/integrations.md).
- `apps/server/` (`@gorihq/server`): standalone Node HTTP adapter used by Docker.
- `apps/worker/` (`@gorihq/worker`): Cloudflare entry point (D1 store, admin API, dashboard) and its tests.
- `apps/dashboard/` (`@gorihq/dashboard`): the operator and member dashboards, plain static files.
- `docs/`: [connecting agents](docs/agents.md), [architecture and roadmap](docs/architecture.md), [deployment](docs/deployment.md), [HTTP API](docs/api.md), [configuration reference](docs/configuration.md), [operations](docs/operations.md), and the [development guide](docs/development.md).
- `apps/docs-site/` (`@gorihq/docs-site`): builds `docs/` into the documentation site at <https://nyt87.github.io/gori/> with a small Node script (no framework). `docs/*.md` is the only source, and a doc is published only when it is listed in `PUBLIC_DOCS` in `apps/docs-site/src/render.js`. Build it with `npm run build -w @gorihq/docs-site` and open `apps/docs-site/_site/index.html` to preview (the output is git-ignored). A push to `main` deploys it through `.github/workflows/pages.yml`.
- Root `gori.config.js`: the startup config (the integrations and their access). Root `Dockerfile` and `wrangler.jsonc`: deployment configuration.

Run commands from the repository root. `npm ci` installs workspace links from the lockfile; `npm test`, `npm run check`, `npm run lint` and `npm run format:check` run checks across workspaces. To target one package, use `npm test --workspace=@gorihq/core`. Root `npm run dev` and `npm start` load the root `.env` file and run the Node app.

Both apps import `@gorihq/core` through its public exports. Keep shared code independent of deployment apps. The dashboard lives in `apps/dashboard` (plain static files, English with Korean localization). Usage and billing modules will be separated when implemented, without requiring separate deployments.

Use ES modules, two-space indentation, and descriptive names. Keep provider calls behind the shared runtime boundary. Test error paths and credential isolation when adding integrations. Real provider calls require credentials and are not exercised by the automated suite.

## Provider references

- [Kakao Local API](https://developers.kakao.com/docs/en/local/dev-guide)
- [OpenDART guide](https://opendart.fss.or.kr/guide/main.do)
- data.go.kr: [금융위원회_기업기본정보](https://www.data.go.kr/data/15043184/openapi.do), [국토교통부_아파트 매매 실거래가 자료](https://www.data.go.kr/data/15126469/openapi.do)
  [Solapi API](https://solapi.com/developers/api/start)
  [NTS business registration status API (data.go.kr)](https://www.data.go.kr/data/15081808/openapi.do)
  [금융위원회_주식시세정보 on data.go.kr](https://www.data.go.kr/data/15094808/openapi.do) (KRX data; also 15094807 indices, 15094806 ETFs, 15094775 listed securities)
  [Bank of Korea ECOS Open API](https://ecos.bok.or.kr/api/)
- [Cloudflare Fetch handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/)

## Releases

CI (`.github/workflows/ci.yml`) runs two jobs on every push to `main` and every pull request, forks included: `lint` (`npm run lint` and `npm run format:check`) and `test` (`npm run check` and `npm test` against PostgreSQL 18). A repository ruleset on `main` requires a pull request with both checks passing and blocks direct and force pushes. Release-please's pull requests get no CI run (they are opened with the workflow's own token), so a repository admin merges them with the ruleset's pull-request bypass.

Every package has its own semver version, all starting at 1.0.0. `.github/workflows/release.yml` runs release-please on every push to `main`; the npm and Docker jobs run only when that push created a release, that is the merge of a release pull request:

- **npm.** After `npm ci`, `npm run check` and `npm test`, each published package whose `package.json` version is not on npm yet is published with provenance, in dependency order: `@gorihq/core`, `@gorihq/storage`, `@gorihq/integrations`, `@gorihq/integration-kit`, `@gorihq/dashboard`. Only what the release bumped is published. It uses npm trusted publishing, with no token: each package's trusted publisher on npmjs.com allows `npm publish` from `NYT87/gori`'s `release.yml`, and the job's `id-token: write` permission lets npm exchange the run's identity for a one-time credential. A fork that opts in with `GORI_RELEASE` publishes under its own npm scope and trusted publishers.
- **Docker.** When `@gorihq/server` was released and `ghcr.io/nyt87/gori:<@gorihq/server version>` is not in ghcr yet, the image is built and pushed with that tag and `:latest`. `@gorihq/server` is not published to npm.
- **release-please** ([release-please](https://github.com/googleapis/release-please), manifest mode, `release-please-config.json` and `.release-please-manifest.json`, `node-workspace` plugin) reads Conventional Commits and opens a release pull request; merging it bumps the versions, changelogs and dependency ranges between the packages (and core's `SERVER_VERSION` in `src/mcp.js`) and tags each package (`core-v1.1.0`). That merge is the push that publishes. `@gorihq/worker` is not published; it is versioned only so the plugin keeps its dependency on core in step.

The manifest records 1.0.0 for every package, so release-please bumps from there. No `bootstrap-sha` is set: the history starts with one initial commit, which is not a Conventional Commit, so release-please finds nothing to release in it, and a commit cannot name its own hash anyway. Release jobs run only in `NYT87/gori` unless a fork sets the `GORI_RELEASE` variable (and its own registry credentials). A breaking change to the plugin interface or the integration contract is a major version of `@gorihq/core`; a breaking change to the integration contract also raises its `CONTRACT`.

## License

Gori is licensed under the **Apache License 2.0** (`Apache-2.0`), copyright NYT87. See [LICENSE](LICENSE) for the full terms. This applies to the repository's original code and documentation unless explicitly noted otherwise; third-party components retain their own licenses.
