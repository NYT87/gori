# Connecting agents

Gori is built for AI agents. Every provider action is a tool with a stable ID, a JSON Schema for its input, and a stable error code, so a model can discover what Gori offers, call it, and recover from mistakes without custom glue code. The same HTTP API also works for scripts and backends that have no agent at all.

There are two ways to connect an agent:

| Path                                              | Status    | Use when                                                                                    |
| ------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------- |
| [Tool calling over HTTP](#tool-calling-over-http) | Available | You run your own agent loop with Claude, OpenAI, or any model that supports tool use.       |
| [MCP server](#mcp-server)                         | Available | Your agent or IDE speaks the Model Context Protocol (Claude Code, Cursor, MCP SDK clients). |

## How an agent uses Gori

1. **Discover.** `GET /v1/tools` returns the tools the workspace can run now (a key integration needs a key, an OAuth integration needs a connected account for the `Gori-User-Id` user) with their `id`, `provider`, `description`, and `inputSchema`. Add `?all=true` to list every tool the key may use. MCP `tools/list` follows the same rule.
2. **Offer.** Your agent passes those tools to the model as tool definitions.
3. **Call.** When the model picks a tool, your agent sends its arguments to `POST /v1/tools/{id}/execute`.
4. **Return.** Send Gori's response back to the model: the provider data on success, or `{"error": "<code>"}` on failure. Error codes are stable and documented in the [HTTP API](api.md#error-codes), so the model can tell a bad argument (`invalid_input`) from a missing credential (`provider_not_configured`) or a rate limit (`provider_rate_limited` with status 429).

Authenticate every request with `Authorization: Bearer <key>`. See [Configuration](configuration.md) for keys and provider credentials.

## Tool calling over HTTP

This example gives Claude every Gori tool and lets it answer a question with them. It uses the official Anthropic TypeScript SDK and its tool runner, which handles the call-and-return loop. Install it in your agent's project with `npm install @anthropic-ai/sdk`; Gori itself does not depend on it.

```js
import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';

const GORI_URL = process.env.GORI_URL; // e.g. http://localhost:3000
const headers = {
  Authorization: `Bearer ${process.env.GORI_API_KEY}`,
  'Content-Type': 'application/json',
};

// 1. Discover Gori's tools and turn each one into a Claude tool.
const { tools: catalog } = await (
  await fetch(`${GORI_URL}/v1/tools`, { headers })
).json();

const tools = catalog.map((tool) =>
  betaTool({
    name: tool.id.replaceAll('.', '_'), // Claude tool names cannot contain dots
    description: `${tool.description} (Gori tool ${tool.id})`,
    inputSchema: tool.inputSchema,
    run: async (input) => {
      const response = await fetch(`${GORI_URL}/v1/tools/${tool.id}/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      // Provider data on success, {"error": "<code>"} otherwise. Both go back to the model.
      return JSON.stringify(await response.json());
    },
  }),
);

// 2. Let Claude decide which tools to call.
const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const message = await client.beta.messages.toolRunner({
  model: 'claude-opus-5-5',
  max_tokens: 16000,
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default', // retry on a fallback model if a request is declined
  tools,
  messages: [{ role: 'user', content: 'Find three cafés in Seongsu-dong.' }],
});

if (message.stop_reason === 'refusal') {
  console.error('The request was declined.');
} else {
  for (const block of message.content) {
    if (block.type === 'text') console.log(block.text);
  }
}
```

Notes:

- **Tool names.** Gori IDs use dots (`kakao_search.search_places`); many model APIs only allow letters, digits, `_`, and `-` in tool names. Replace dots with underscores, as above, and keep the original ID for the execute URL. The planned MCP server uses the same convention.
- **Validation.** Gori validates every input against the tool's schema and answers `400 invalid_input` when it does not match. Returning that error to the model lets it fix its call.
- **Other models.** The pattern is the same for any model with tool use: map `inputSchema` to the model's parameter schema field and forward the arguments to the execute route.

## Errors an agent can act on

Gori errors are stable codes; return them to the model as the tool result so it can correct itself. Each recorded call also carries its execution id: `execution_id` in the HTTP body, and over MCP in the result's `_meta` (`"gori/execution_id"`) and at the end of an error's text, as `(execution <id>)`. Report it when asking a human about a failed call: they find the call by that id in the dashboard.

| Code                                                                          | What the agent can do                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid_input`                                                               | Fix the arguments to match the tool's schema.                                                                                                                                                                                                                          |
| `provider_not_connected`, `provider_not_configured`                           | Ask a human to add the provider's credentials.                                                                                                                                                                                                                         |
| `connection_required`                                                         | Name a connection from the returned labels (`list_connections` over MCP, `GET /v1/connections` over HTTP; for Kakao Search, OpenDART, data.go.kr, NTS business status, KRX, ECOS and KIS the error itself lists the saved keys), or ask a human to connect an account. |
| `connection_pending`                                                          | The person has not finished approving that connection yet. Wait for them, then retry.                                                                                                                                                                                  |
| `connection_not_found`, `connection_scope_missing`, `connection_expired`      | Pick a different connection, or ask a human to reconnect the account in the dashboard.                                                                                                                                                                                 |
| `integration_not_enabled` (403)                                               | The workspace may not use that integration (it is private on this deployment). Tell the user to ask their Gori admin; retrying won't help.                                                                                                                             |
| `tool_not_allowed` (403)                                                      | This key may not call that tool (or use connections). Tell the user; retrying won't help.                                                                                                                                                                              |
| `rate_limited` (429)                                                          | Too many calls to that provider this minute. Wait the `Retry-After` seconds (MCP: the wait in the message), then retry once.                                                                                                                                           |
| `no_data` (404)                                                               | The provider found nothing for that request, for example an unknown `corp_code`. Change the arguments (search first to find the code); retrying unchanged won't help.                                                                                                  |
| `quota_exceeded` (429)                                                        | The workspace used its monthly allowance; wait for the reset date or ask a human to raise the limit. Do not retry in a loop.                                                                                                                                           |
| `idempotency_key_required` (400)                                              | The tool changes data (`access: "write"`). Send an `Idempotency-Key` header (MCP: `idempotency_key`): a new unique string per intended action, 1 to 255 visible ASCII characters.                                                                                      |
| `idempotency_key_reused` (422)                                                | That key already belongs to a different call. Use a new key for a new action.                                                                                                                                                                                          |
| `pending_approval` (202; MCP text)                                            | The write is held for the account owner, or for a workspace member when it runs on a saved key (`approver: members`). Give them `approval_url`; do not open or post it yourself. Poll `get_approval` (MCP) or `GET /v1/approvals/{id}`. See below.                     |
| `approval_not_found` (404)                                                    | No such approval for this workspace and `Gori-User-Id`. Check the id and the header.                                                                                                                                                                                   |
| `connection_not_approvable` (409)                                             | This write cannot be held for approval on this connection (for example `GORI_PUBLIC_URL` is not set). It did not run; tell a human.                                                                                                                                    |
| `idempotency_in_progress` (409)                                               | The first call with this key has not finished, or broke off. Do not send it again with a new key yet: check at the provider whether it took effect.                                                                                                                    |
| `media_failed` (422)                                                          | `instagram.create_post`: Instagram could not process the media; fix the URL or format and retry.                                                                                                                                                                       |
| `provider_rate_limited` (429), `provider_error` (502), `provider_unavailable` | The provider failed or rate-limited; retry later with backoff.                                                                                                                                                                                                         |

## Write tools and idempotency keys

A tool whose `access` in `GET /v1/tools` is `write` (MCP: `readOnlyHint: false` in its annotations) changes data at the provider. The built-in write tools are `gmail.send_email`, `gmail.forward_message`, `gmail.create_draft`, `gmail.send_draft`, `gmail.delete_draft`, `gmail.modify_labels`, `gmail.trash_message`, `instagram.create_post`, `instagram.reply_to_comment`, `instagram.hide_comment`, `instagram.delete_comment`, `youtube.create_playlist`, `youtube.update_playlist`, `youtube.delete_playlist`, `youtube.add_playlist_item`, `youtube.delete_playlist_item`, `youtube.update_video`, `youtube.delete_video`, `youtube.rate_video`, `youtube.post_comment`, `youtube.reply_to_comment`, `youtube.delete_comment`, `youtube.moderate_comment`, `kakao.send_to_me`, `kakao.send_to_friends`, `kakao.create_calendar_event`, `kakao.update_calendar_event`, `kakao.delete_calendar_event`, `naver.create_calendar_event`, `solapi.send_sms` and `solapi.send_alimtalk`; every other built-in tool is `read`. Built-in writes need an `Idempotency-Key`. Custom MCP tools that are not marked read-only are writes too.

- Send a fresh key per intended action (a UUID works) and keep it for retries of that same action. A built-in write tool refuses a call without one.
- After a timeout or a network error, retry with the same key and the same arguments. If the first call finished, the answer is a replay: the first call's status, `replayed: true` and its `execution_id` (header `Idempotent-Replayed: true`; over MCP, an `already_done` text and `_meta` `gori/replayed`). Treat that as the first call's outcome; nothing ran again and the provider's data is not returned.
- `idempotency_in_progress` means the first call is unfinished or broke off after the provider may have received it. Do not guess: ask the provider (or a human) whether it took effect.
- A failed write that reached the provider is replayed too. To try again after a failure, use a new key. A call refused before reaching the provider (rate limit, quota, a missing connection) frees its key.
- `instagram.create_post` can answer `{ "status": "in_progress", "container_id" }` when Instagram is still processing the media: nothing is published yet. Wait a little, then call it again with only that `container_id` and a new key to publish it. Publishing needs Meta app review for `instagram_business_content_publish`.
- A built-in write tool normally needs approval first: the account owner's, or a workspace member's for a write on a saved key. See [Approvals](#approvals).
- Keys last 24 hours and belong to the workspace. Custom MCP tools never require a key, but accept an optional one.

### Approvals

A built-in write tool answers `202 { "status": "pending_approval", "approval_id", "approval_url", "approver", "expires_at" }` instead of running (MCP: a `pending_approval` text with the link, and `_meta` `gori/approval_id`). Gori runs the write once the owner of the connected account approves it.

- Hand `approval_url` to the person and tell them what is waiting. Do not open it, fetch it or post it in a shared place: it is a bearer link, and approving needs the person's sign-in at the provider (Google asks them to pick the account, as it cannot force a fresh login), in the browser where they opened the link.
- Poll `get_approval` (MCP) or `GET /v1/approvals/{approval_id}` every few seconds (free, limited to 60 a minute) until the status leaves `pending`: `approved` (the write ran; `execution_id` names it, and `error` holds the code if the provider failed), `denied`, `expired` (15 minutes; call again with a new idempotency key if still wanted) or `failed` (it never reached the provider; `error` says why).
- A write on the workspace's saved key (for example an SMS sender key) is approved by a workspace member on the Gori dashboard: `approver` is `members`, the MCP text says so, and `approval_url` opens the dashboard's Approvals page, which needs the member's own sign-in. Tell the person that a member of their workspace must approve it there.
- Repeating the call with the same idempotency key returns the approval's state, not a second approval.
- A write the owner has set to `none` in the dashboard runs at once, as before.

## Plain API

Agents are the main audience, but nothing in Gori requires one. Any HTTP client can list tools and execute them:

```sh
curl http://localhost:3000/v1/tools/kakao_search.search_places/execute \
  -H "Authorization: Bearer $GORI_API_KEY" \
  -H 'Content-Type: application/json' -d '{"query":"성수 카페"}'
```

See the [HTTP API](api.md) for every route, limit, and error code.

## MCP server

Gori serves the Model Context Protocol at `https://<your-gori>/mcp` on both the Docker and Cloudflare Workers deployments. It uses the Streamable HTTP transport, stateless, with the same `Authorization: Bearer <key>` as the HTTP API: an operator key or a workspace key. See [HTTP API: MCP](api.md#mcp) for the protocol details. An agent sees only the tools of integrations its workspace may use, narrowed further by a key's scope.

- Lists the catalog tools the caller may use, with underscore names (`kakao_search_search_places`, `kakao_search_search_address`, `gmail_search_messages`, `gmail_get_message`, `kakao_get_profile`, `kakao_list_calendars`, `kakao_list_calendar_events`, `naver_get_profile`, the `dart_*` tools such as `dart_list_disclosures`, `dart_get_company` and `dart_get_financial_accounts`, `nts_business_status`, the `datagokr_*` tools `datagokr_search_companies` and `datagokr_list_apartment_trades`, the `youtube_*` tools such as `youtube_search_videos`, the `instagram_*` tools such as `instagram_list_media`, and the `solapi_*` tools such as `solapi_send_sms`), an English summary, and the original input schema, plus `list_connections`, which returns the accounts connected to the workspace.
- Also lists the tools of the workspace's own [custom MCP servers](api.md#custom-mcp-servers), named `mcp_<server>_<tool>`, and returns their results unchanged. Keys with a scope do not see them. Tools of a server that uses OAuth act as a connected account and take `connection` like Gmail tools.
- Tools that act on a connected account (Gmail, YouTube, Instagram, Kakao, Naver) take an optional `connection` argument naming one of those accounts; with several connected and none named, the error lists the labels so the model can pick one. See [OAuth connections](api.md#oauth-connections).
- Kakao Search, OpenDART, data.go.kr, NTS business status, KRX, ECOS and KIS tools take the same optional `connection` when the workspace saved several keys for that service; the `connection_required` error lists their labels. See [Key connections](api.md#key-connections).
- Returns provider data as structured content, and Gori error codes as tool errors the model can read and act on (for example `provider_not_connected: this workspace has no kakao_search credentials. Ask the Gori operator to add them.`).
- Records MCP calls in usage history next to HTTP executions, marked with the channel `mcp`.

Client setup:

```sh
# Claude Code
claude mcp add --transport http gori https://<your-gori>/mcp \
  --header "Authorization: Bearer <key>"
```

```json
{
  "mcpServers": {
    "gori": {
      "url": "https://<your-gori>/mcp",
      "headers": { "Authorization": "Bearer <key>" }
    }
  }
}
```

An app that acts for many people adds `Gori-User-Id` so the agent sees and uses only that person's connected accounts (see [HTTP API: OAuth connections](api.md#oauth-connections)):

```json
{
  "mcpServers": {
    "gori": {
      "url": "https://<your-gori>/mcp",
      "headers": { "Authorization": "Bearer <key>", "Gori-User-Id": "user-42" }
    }
  }
}
```

The snippets with `mcpServers` are the shape Cursor uses in `mcp.json`. Any MCP client that supports Streamable HTTP and a custom `Authorization` header works the same way. Browsers are refused unless their origin is listed in `GORI_MCP_ALLOWED_ORIGINS`; agents and IDEs send no `Origin` header and are always accepted.
