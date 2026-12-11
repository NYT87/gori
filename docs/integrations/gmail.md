# Setting up Gmail

Gmail and [YouTube](youtube.md) share one Google OAuth app and one set of Google accounts. Set the app up once in a Google Cloud project, then connect accounts to Gmail and to YouTube separately.

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)), and a Google Cloud project.

1. **Enable the APIs** under APIs & Services → Library: **Gmail API** for the Gmail tools, **YouTube Data API v3** for the YouTube tools. A tool whose API is off fails with `502 provider_error`.
2. **Set up the consent screen**, then under Data Access add the scopes you will tick in Gori: `.../auth/gmail.readonly` and `.../auth/youtube.readonly`, plus `.../auth/gmail.send`, `.../auth/gmail.compose`, `.../auth/gmail.modify` and `.../auth/gmail.labels` for the Gmail write tools and `.../auth/youtube.force-ssl` for the YouTube write tools and comment reads.
3. **Create the client**: an OAuth client of type "Web application" with the redirect URI shown on Gori's Google **Integration** page, `<GORI_PUBLIC_URL>/v1/oauth/callback`.
4. **Enter the app in Gori.** On the dashboard's **Integrations** page open Google, enter the client ID and secret, and choose the permissions the app is set up for, grouped by integration (Gmail, YouTube). This list is the limit of what connections may ask for. From a shell: `npm run admin -- oauth provider set google --client-id <id> --scopes https://www.googleapis.com/auth/gmail.readonly,https://www.googleapis.com/auth/youtube.readonly`, with the secret on stdin or at a hidden prompt.
5. **Connect an account.** On the workspace's **Integrations** tab open Gmail, choose **Connect account**, tick the permissions this connection gets, and approve at Google.
6. **Test.** Call `gmail.search_messages` with a query.

## Scopes and tools

| Scope | Google's class | Tools |
| --- | --- | --- |
| `gmail.readonly` | restricted | the read tools, and `gmail.forward_message` with `gmail.send` |
| `gmail.send` | sensitive | `gmail.send_email`, `gmail.forward_message` |
| `gmail.compose` | restricted | the draft tools |
| `gmail.modify` | restricted | `gmail.modify_labels`, `gmail.trash_message` |
| `gmail.labels` | non-sensitive | `gmail.list_labels` |

Each tool's required scope is listed with it below. A tool on a connection without its scope answers `409 connection_scope_missing`; reconnect and tick it.

## Who can connect

For an External app, while it is in testing mode, only the accounts listed as test users can connect, and Google expires their grants after 7 days, so those connections show "Needs reconnecting" weekly. For anyone else, publish the app and have Google verify it: restricted scopes need verification plus a security assessment, sensitive ones verification only. Tick only what you use. An Internal app (one Google Workspace organization) has none of these limits and needs no verification.

## A workspace's own Google app

A workspace can use its own Google app instead, for its own name on the consent screen, its own permissions and its own quota: open Gmail from the workspace's **Integrations** tab and choose Configure your own credentials on the row for its own Google app. Register the same redirect URI and give its Cloud project the same setup as steps 1 and 2.
