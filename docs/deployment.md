# Deployment

How to run Gori with Docker, Docker Compose and PostgreSQL, or on Cloudflare Workers. Every environment variable is in the [configuration reference](configuration.md).

## Docker

```sh
docker build -t gori .
docker run --rm --env-file .env -p 3000:3000 gori
```

The container runs as a non-root user. Put HTTPS termination in front of it for remote use. It needs storage: mount a volume for the SQLite file (`-v gori-data:/app/data` with `GORI_SQLITE_PATH=/app/data/gori.sqlite`), or use Docker Compose with PostgreSQL (next section). The image reads `/app/gori.config.js`; mount your own file there to change the integrations or their access (see [Configuration](configuration.md#startup-config-goriconfigjs)).

## Docker Compose with PostgreSQL

Set `GORI_API_KEY` (at least 32 characters), `POSTGRES_PASSWORD` and `GORI_ENCRYPTION_KEYS` in `.env` (start from `.env.example`), then run:

```sh
docker compose up --build -d
docker compose logs -f gori
docker compose down
```

Compose runs PostgreSQL 18 with a named persistent volume and no published database port. Gori waits for database health, applies checksum-checked migrations, and exposes port 3000 on localhost. `/ready` checks database connectivity; `/health` remains a liveness endpoint. Database data survives `docker compose down`; adding `-v` deletes the volume.

The Node app selects storage with `GORI_STORAGE`: `sqlite` (requires `GORI_SQLITE_PATH`; the parent directory must exist) or `postgres`. It is required: without it the server refuses to start. For PostgreSQL, use `DATABASE_URL` for an external database, or standard `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD` settings; `npm ci` installs the driver. Startup fails with the underlying error if storage cannot be opened. Configure verified TLS for remote database connections as required by your provider.

Storage also requires `GORI_ENCRYPTION_KEYS` (generate with `npm run admin -- encryption-key generate`). With storage enabled, workspace API keys authenticate requests and use that workspace's own provider credentials. Manage them with the operator CLI:

```sh
npm run admin -- workspace create "Acme"
npm run admin -- key create <workspaceId> agent          # the token is shown once
echo '{"restApiKey":"..."}' | npm run admin -- credential add <workspaceId> kakao_search
npm run admin -- credential list <workspaceId>
npm run admin -- credential rotate                        # after adding a new first key to GORI_ENCRYPTION_KEYS
```

Usage and history are recorded for every authenticated tool call and admin action:

```sh
npm run admin -- usage --by tool --since 30d              # counts, successes, errors, average ms
npm run admin -- executions --workspace <workspaceId> --limit 20
npm run admin -- audit --since 7d
npm run admin -- usage prune --before 2026-01-01          # deletes old execution rows
npm run admin -- audit prune --before 2026-01-01          # deletes old audit events
```

In Docker Compose, run `docker compose exec gori node apps/server/src/admin.js <command>`. Secrets are read from stdin or a hidden prompt, never from arguments, and are never printed.

The same operations are available over HTTP for the dashboard and scripts, and the dashboard is served at `/admin/` on the same port (see below). Set `GORI_ADMIN_KEY` (at least 32 characters, different from `GORI_API_KEY`) to enable `/v1/admin/*`; leave it unset to keep it off. See the [admin API reference](api.md#admin-api).

### Dashboard

With `GORI_ADMIN_KEY` set, open `http://localhost:3000/admin/` and sign in with that key. The dashboard manages integrations (their platform keys; who may use each is set in `gori.config.js`), workspaces, API keys and provider credentials, and shows usage, executions and the audit log, in English or Korean, in light or dark. It is served by the same Node server (no extra service or build step) and is off whenever the admin API is off. The key is kept only for the life of the browser tab.

### Members

With storage and `GORI_PUBLIC_URL` set, workspace members get their own dashboard at `/dashboard/` (no admin key needed). They sign in with a code emailed to them, accept invites, and manage their workspace's API keys, credentials, connections and members; quota and platform settings stay with the operator. Set `GORI_EMAIL_PROVIDER` (`resend`, or `mailpit` with `docker compose --profile dev up`) to send the emails; without one, the operator reads codes from the admin API, and `GORI_ENV=development` logs them. See [operations](operations.md#members-and-sign-in). Only members and invited emails can sign in; a self-hosted install leaves `GORI_SIGNUP` off (the default), and a hosted one sets `GORI_SIGNUP=true` to let anyone sign up (see [configuration](configuration.md)).

The `pg` driver and its transitive dependencies are pinned in `package-lock.json`. The Docker image and Compose stack have been verified locally: health, readiness, migrations, restart, database outage recovery, and startup failure reporting.

## Providers that need a fixed Korean IP

Some Korean providers accept calls only from registered, fixed IP addresses, often Korean ones. Naver Commerce (SmartStore) is one: it answers `403` to any other address, and an IPv6 address is not accepted. Coupang (Wing) is another: up to 10 addresses registered in Wing, `403` for any other. A Cloudflare Worker has no fixed outbound address, so such an integration runs on Node or Docker only, on a host with a static IPv4 address (in a Korean region where the provider recommends it). Gori keeps it out of the default list: it is a separate package, listed in `gori.config.js` only by operators who can use it. See the [Naver Commerce](integrations/naver_commerce.md) and [Coupang](integrations/coupang.md) setup guides; a refused address is reported as `403 provider_ip_blocked`, also when data.go.kr (so the data.go.kr and KRX tools) answers with code `29` or `32`.

A live test on 2026-12-16 used a temporary Worker and keyless requests, compared with the same requests from Korea:

- Placed in the US (IAD), Hong Kong (HKG) and Seoul (ICN), 2 runs each, `api.odcloud.kr`, `apis.data.go.kr`, `ecos.bok.or.kr`, `opendart.fss.or.kr`, `openapi.koreainvestment.com`, `openapivts.koreainvestment.com` and `dapi.kakao.com` answered as they do from Korea.
- Placed in Frankfurt (FRA), `apis.data.go.kr` timed out (10 s) in 11 of 12 runs, while `api.odcloud.kr` answered in all 12. The others were called in only 2 runs, and answered.
- Not tested: calls with a real key (a provider could refuse an address only after accepting a key), and a Node server outside Korea.

So a Worker is not always refused, but where Cloudflare runs it decides, and a provider that cannot be reached looks like an outage: `502 provider_unavailable`, not `provider_ip_blocked`. If the data.go.kr or KRX tools fail that way, run the Node server in Korea, or on Workers set `"placement": { "region": "aws:ap-northeast-2" }` in `wrangler.jsonc`. That answered in the test, but it moves the whole Worker, and it is a placement hint, not a fixed or guaranteed Korean IP.

## Cloudflare Workers

**Deploy to Cloudflare.** The Deploy to Cloudflare button in the [README](../README.md) copies this repository into your GitHub account, creates the D1 database from
`wrangler.jsonc` (it writes the new `database_id` into your copy), and builds with Workers Builds. It asks for the Worker's
secrets, listed in `.dev.vars.example`:

| Secret | Value |
| --- | --- |
| `GORI_API_KEY` | At least 32 characters: `openssl rand -hex 32` |
| `GORI_ADMIN_KEY` | At least 32 characters, different from `GORI_API_KEY`: `openssl rand -hex 32` |
| `GORI_ENCRYPTION_KEYS` | `id:base64key` with a 32-byte key: `echo "k1:$(openssl rand -base64 32)"`. Keep a copy: without it saved credentials cannot be read. |

The deploy command is the root `npm run deploy` (`npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`), so every
push to your copy applies new migrations before it deploys; keep it when the setup page shows it. If the setup page also lists
the variables of `.env.example`, those are for Node and Docker: leave them empty. After the first deploy, add `GORI_PUBLIC_URL`
(your Worker's origin, such as `https://gori.<account>.workers.dev`) as a secret or variable before connecting OAuth accounts or
inviting members, and the email settings from [Configuration](configuration.md) for member sign-in.

**By hand.** Install the Cloudflare Wrangler CLI and authenticate. Create the D1 database and put its id into `wrangler.jsonc` (replacing the placeholder `database_id`), then:

```sh
npx wrangler d1 create gori
npx wrangler d1 migrations apply DB --remote
npx wrangler secret put GORI_API_KEY           # at least 32 characters: openssl rand -hex 32
npx wrangler secret put GORI_ENCRYPTION_KEYS   # generate with: npm run admin -- encryption-key generate
npx wrangler secret put GORI_ADMIN_KEY         # at least 32 characters: openssl rand -hex 32
npx wrangler deploy
```

Apply migrations before every deploy that adds one. Gori 1.0.0 starts from the initial migration `packages/storage/migrations/0001_initial.sql`, and later releases add numbered files after it; a database (D1, SQLite or PostgreSQL) created by a pre-1.0 build has no upgrade path and must be recreated. The admin dashboard is at `/admin/`, where provider keys are entered; Wrangler bundles `gori.config.js`, so redeploy after changing it. Set `GORI_PUBLIC_URL` too before connecting OAuth accounts. The D1 binding is required: without it every request answers 503.

### Updating your deployment

Updates never arrive on their own: a deployment runs the code in its own repository until you bring a new release in.

- **Deployed with the button.** The button made a copy of this repository in your account, not a fork, so it has no link back here. Bring a release in and push it; Workers Builds then runs `npm run deploy`, which applies new migrations before deploying:

  ```sh
  git remote add upstream https://github.com/NYT87/gori.git
  git pull upstream main     # add --allow-unrelated-histories the first time if your copy started without this history
  git push
  ```

  Your copy changed `database_id` in `wrangler.jsonc`; keep your value if a pull conflicts on that line.
- **Want easy updates? Fork instead.** Fork this repository, create the D1 database once (`npx wrangler d1 create gori`, then put its id in your fork's `wrangler.jsonc`), and connect the fork to Workers Builds in the Cloudflare dashboard with `npm run deploy` as the deploy command. Updating is then GitHub's **Sync fork** button.
- **Deployed by hand.** `git pull`, then `npm run deploy` (or the `migrations apply` and `deploy` commands above).
- **Docker and Node.** Pull the new image (`ghcr.io/nyt87/gori:<version>` or `:latest`) or the new code and restart; see the Docker sections above.

**How migrations run.** Migrations are numbered SQL files in `packages/storage/migrations/`, and each database records the ones it has applied, so an update applies only the new ones, in order, once.

- **D1 (Workers):** `wrangler d1 migrations apply DB --remote` (part of `npm run deploy`) applies them and tracks them in D1's `d1_migrations` table. It runs before the new Worker deploys, so for a moment the old Worker runs against the new schema. Gori writes migrations additively where it can so the old code keeps working; a release whose migration cannot be additive says so in its notes. If the migration step fails, nothing deploys.
- **SQLite and PostgreSQL (Node, Docker):** the server applies new migrations at startup, before it serves requests, and checks each applied file's checksum. An edited migration stops startup with a checksum error.
- **Release notes:** a release that needs more than a deploy says so in [Schema changes and upgrades](operations.md#schema-changes-and-upgrades), for example per-integration connections (`0002`), which turns existing Google connections into Gmail connections and changes `POST /v1/connections/start`.
- **Back up first:** D1 has Time Travel (`npx wrangler d1 time-travel info DB`) to restore to a point before the update; for PostgreSQL and SQLite see [Operations](operations.md).

For local Workers development, copy `.dev.vars.example` to `.dev.vars` (ignored), fill it in and run `npx wrangler dev`. Wrangler is not pinned in this repository. The Worker bundles with Wrangler 4 (`npx wrangler deploy --dry-run`); it has not been verified against a live D1 database in this environment.
