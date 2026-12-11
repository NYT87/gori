# Custom MCP servers

A custom MCP server is a remote [Model Context Protocol](https://modelcontextprotocol.io) server that one workspace adds itself. Gori connects to it, lists its tools, and serves them next to the built-in ones, so an agent calls them through the same API key, quota and audit. Use it when a service already runs an MCP server and you do not need a built-in integration. The endpoint reference is in the [API](api.md#custom-mcp-servers).

## Requirements

- The server speaks **Streamable HTTP** (the remote MCP transport). Local servers started by a command (stdio) are not supported.
- Its URL uses `https` and names a public host, at most 1000 characters, with no credentials in it. IP addresses and local names (`localhost`, `*.local`, `*.internal`, names without a dot) are refused.
- Custom MCP is public for the deployment. An operator can make it private with `mcp: 'private'` in [`gori.config.js`](configuration.md#startup-config-goriconfigjs); then adding, changing and connecting a server answer `403 integration_not_enabled` and its tools are hidden.
- For `dcr_oauth` servers, `GORI_PUBLIC_URL` must be set (see [Configuration](configuration.md)).

## Add a server

In the dashboard, open the workspace, then **Integrations**, then **Custom MCP**, and add a server. The same page exists in the admin and member dashboards. Without the dashboard, use the [admin](api.md#admin-api) or member dashboard API; there is no workspace-key route.

| Field | Meaning |
| --- | --- |
| Display name | Shown in the dashboard. It must be unique in the workspace (`409 name_taken`). Its letters and digits become the server's slug, fixed when it is added. |
| MCP server URL | The `https` endpoint of the server. |
| Authentication | `none`, `api_key` or `dcr_oauth`, below. |
| API key | For `api_key`. Write-only: encrypted, never shown again, shared by everyone in the workspace. Leave it empty on edit to keep the saved key. |
| Header name | Advanced, `api_key` only. The header carrying the key. Default `Authorization`. |
| Header prefix | Advanced, `api_key` only. Sent before the key with a space. Default `Bearer`; leave it empty to send the key alone. |

Authentication options:

- **`none`**: no credentials are sent. Right for public servers.
- **`api_key`**: one key sent on every request as `<header name>: <prefix> <key>`.
- **`dcr_oauth`**: each person signs in at the server's own authorization server. Gori registers itself there (dynamic client registration, S256 PKCE) when the server is saved, then accounts are connected on the Connections tab, each with a label. The server's tools appear after the first account connects, and act as that account; with several accounts, a call names one with `connection`.

Saving a `none` or `api_key` server connects to it (`initialize`, then `tools/list`, up to 200 tools). A wrong URL or key is refused with `502 mcp_server_unavailable` and nothing is stored. Saving it again, even with no changes, refreshes the tools. A `dcr_oauth` server's tools need an account's token, so they are listed when an account connects and again at every new connection; saving it unchanged keeps the cached tools. To refresh them, connect or reconnect an account.

## Tools

Each remote tool becomes `mcp.<slug>.<remote name>` (for example `mcp.acme.list.items`); over MCP the dots become underscores (`mcp_acme_list_items`). Renaming a server keeps its tool IDs. A tool is skipped, and counted in `skipped`, when its name is not a valid MCP name, its Gori MCP name would pass 64 characters, or it repeats another's. Results come back unchanged: `data` is the remote server's `content` and `structuredContent`.

## Limits

- A server belongs to the workspace that added it.
- Keys with a [scope](api.md#authentication) do not see custom tools; use a key without a scope.
- Each call counts toward the [monthly quota](api.md#monthly-quota). There is no per-minute rate limit.
- Every call opens a fresh session with a 30-second timeout. Responses are capped at 1 MiB and redirects are never followed.
- An unreachable server is `502 provider_unavailable`; any other failure is `502 provider_error`. The server's own error body is never forwarded.

## Approval and security

Custom MCP tools never wait for [approval](operations.md#write-approvals), even when a tool changes data: Gori cannot tell what a remote tool does, so add only servers you trust. Keep Gori's outbound network away from internal services, because a hostname that resolves to a private address is not checked. Keys are encrypted per workspace and server and never logged. Server changes are audited (`workspace.mcp_server.create`, `.set`, `.delete`) with the host only, never the URL's path or query.

## Example

한국산업인력공단 (HRD Korea) runs a public server that needs no key:

- Display name: `HRD Korea`
- MCP server URL: `https://openapi.hrdkorea.or.kr/mcp`
- Authentication: `none`

About 45 read-only tools appear, such as qualification exam schedules and EPS-TOPIK information. See [Korean public MCP servers](api.md#korean-public-mcp-servers) for the list of servers and what to check before relying on one.
