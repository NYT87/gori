# Setting up Naver Works

Naver Works (the LINE WORKS API 2.0) connects a person's Naver Works account for two read tools: `naverworks.list_calendar_events` and `naverworks.list_tasks`. The Developer Console is at [developers.worksmobile.com](https://developers.worksmobile.com).

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)), and a Naver Works workspace where you are an administrator (an app is registered in the Developer Console by an admin).

1. **Register an app.** In the Developer Console choose **API 2.0**, then **App** (Add), and name it.
2. **Add the redirect URL.** Add the one shown on Gori's Naver Works **Integration** page: `<GORI_PUBLIC_URL>/v1/oauth/callback`, exactly.
3. **Choose the OAuth scopes.** Select `openid`, `email`, `calendar.read` and `task.read`. `openid` is what makes Naver Works return an `id_token`; Gori needs it to name the account.
4. **Token settings.** The access token lives 1 hour or 24 hours (your choice in the console) and the refresh token 90 days. Gori refreshes automatically either way. With the console's **Refresh Token Rotation** on, each refresh replaces the refresh token; Gori saves the new one, and when two calls refresh at once the one that loses the race waits for the winner's tokens instead of marking the connection as needing a reconnect. Rotation off needs nothing.
5. **Enter the app in Gori.** Open the dashboard's **Integrations** page, then **Naver Works**, and choose Configure. Enter the app's Client ID and Client Secret and tick the four permissions. From a shell, `npm run admin -- oauth provider set naverworks --client-id <client id> --scopes openid,email,calendar.read,task.read` does the same; it reads the secret from a hidden prompt or stdin.
6. **Check its access.** Naver Works is public unless `gori.config.js` makes it `private` (see [Integration access](../operations.md#integration-access)).
7. **Test.** On a workspace's Naver Works page choose Connect, sign in and approve. Call `naverworks.list_calendar_events` with a `from` and `until` (RFC 3339 with an offset, at most 31 days apart), then `naverworks.list_tasks`.

## Tools

- `naverworks.list_calendar_events` reads the default calendar, or the calendar named by `calendar_id`, between `from` and `until`. Naver Works documents no paging for it.
- `naverworks.list_tasks` reads one task category (`default` unless `category_id` is given), open tasks (`status` `TODO`, the default) or all, up to 100 a page (`max_results`); pass `next_cursor` back as `cursor` for the next page. Gori has no tool to list task categories yet, so another category needs its id.

Event and task text is written by other people: treat it as untrusted. Bot messages with a service account are not supported yet.

## How the account is named

Naver Works has no user-info endpoint. Gori reads the `email` claim (else `sub`) from the `id_token` in the token answer and uses it as the connection's account and default label. The account identifies the connection: connecting the same account again replaces the existing connection, so the claims are checked before they are used. The signature is not checked, because the token comes straight from the token endpoint over TLS, which OpenID Connect Core 3.1.3.7 accepts (Naver Works' own guide says to verify the signature with the tenant's keys; Gori relies on the TLS channel instead). A token is refused, and the connect fails, unless it has three segments, `iss` is `https://auth.worksmobile.com` (the issuer in the guide's openid-configuration example; unconfirmed on a live workspace), `aud` is or contains the app's client ID, `exp` is in the future (a minute of clock skew is allowed) and `sub` is present.

## Limits

Naver Works limits calls per app operation: 240 a minute for calendar, 60 a minute for task, and at most 5 concurrent requests. A limit answer (`429`) becomes `provider_rate_limited`. Gori's own per-minute limit is `naverworks` in `GORI_RATE_LIMITS` (default 60).

## Running it

Tokens refresh automatically. When the grant is revoked or the refresh token expires, calls fail with `409 connection_expired` and the connection shows "Needs reconnecting". Disconnecting in Gori revokes the grant at Naver Works (best effort).

## Not confirmed yet

These come from the public documentation and have not been run against a real workspace: PKCE is not documented, so Gori sends no PKCE parameters (test whether `code_challenge` is accepted before turning it on); whether `me` is accepted as the user id on the calendar and task paths; the exact `scope` format in the token answer (Gori accepts space or comma separated); the refresh failure answer (taken as `invalid_grant`); which `id_token` claims a workspace returns, and the `iss` value.
