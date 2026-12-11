# Setting up Naver Works

Naver Works (the LINE WORKS API 2.0) connects a person's Naver Works account for two read tools: `naverworks.list_calendar_events` and `naverworks.list_tasks`. The Developer Console is at [developers.worksmobile.com](https://developers.worksmobile.com).

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)), and a Naver Works workspace where you are an administrator (an app is registered in the Developer Console by an admin).

1. **Register an app.** In the Developer Console choose **API 2.0**, then **App** (Add), and name it.
2. **Add the redirect URL.** Add the one shown on Gori's Naver Works **Integration** page: `<GORI_PUBLIC_URL>/v1/oauth/callback`, exactly.
3. **Choose the OAuth scopes.** Select `openid`, `email`, `calendar.read` and `task.read`. `openid` is what makes Naver Works return an `id_token`; Gori needs it to name the account.
4. **Token settings.** The access token lives 1 hour or 24 hours (your choice in the console) and the refresh token 90 days. Gori refreshes automatically either way, and copes with the console's **Refresh Token Rotation** being on or off.
5. **Enter the app in Gori.** Open the dashboard's **Integrations** page, then **Naver Works**, and choose Configure. Enter the app's Client ID and Client Secret and tick the four permissions. From a shell, `npm run admin -- oauth provider set naverworks --client-id <client id> --scopes openid,email,calendar.read,task.read` does the same; it reads the secret from a hidden prompt or stdin.
6. **Check its access.** Naver Works is public unless `gori.config.js` makes it `private` (see [Integration access](../operations.md#integration-access)).
7. **Test.** On a workspace's Naver Works page choose Connect, sign in and approve. Call `naverworks.list_calendar_events` with a `from` and `until` (RFC 3339 with an offset, at most 31 days apart), then `naverworks.list_tasks`.

## Tools

- `naverworks.list_calendar_events` reads the default calendar, or the calendar named by `calendar_id`, between `from` and `until`. Naver Works documents no paging for it (only `fromDateTime` and `untilDateTime`; the 31-day cap is Gori's own). Each event carries its `recurrence` rule strings (RRULE and EXDATE).
- `naverworks.list_tasks` reads one task category (`default` unless `category_id` is given), open tasks (`status` `TODO`, the default) or all, up to 100 a page (`max_results`); pass `next_cursor` back as `cursor` for the next page. Gori has no tool to list task categories yet, so another category needs its id.

Event and task text is written by other people: treat it as untrusted. Bot messages with a service account are not supported yet.

## How the account is named

Naver Works has no user-info endpoint. Gori reads the `email` claim (else `sub`) from the `id_token` in the token answer and uses it as the connection's account and default label. The account identifies the connection: connecting the same account again replaces the existing connection, so the claims are checked before they are used. The signature is not checked, because the token comes straight from the token endpoint over TLS, which OpenID Connect Core 3.1.3.7 accepts (Naver Works' own guide says to verify the signature with the tenant's keys; Gori relies on the TLS channel instead). A token is refused, and the connect fails, unless it has three segments, `iss` is `https://auth.worksmobile.com` (the issuer in the guide's openid-configuration example; unconfirmed on a live workspace), `aud` is or contains the app's client ID, `exp` is in the future (a minute of clock skew is allowed) and `sub` is present.

## Limits

Naver Works limits calls per API operation ([rate limits](https://developers.worksmobile.com/en/docs/rate-limits)): task, 60 a minute per operation; other operations, calendar included, 240 a minute on the Standard and Advanced plans; at most 5 concurrent requests. A limit answer (`429`) becomes `provider_rate_limited`. Gori's own per-minute limit is `naverworks` in `GORI_RATE_LIMITS` (default 60).

## Running it

Tokens refresh automatically. When the grant is revoked or the refresh token expires, calls fail with `409 connection_expired` and the connection shows "Needs reconnecting". Disconnecting in Gori revokes the grant at Naver Works (best effort).

## Not confirmed yet

These come from the public documentation and have not been run against a real workspace. A checklist for the first live test:

- [ ] Register the app (see above) and connect one account.
- [ ] Record the real `iss` of the `id_token` (the docs' sample discovery document gives `https://auth.worksmobile.com`; discovery lives at `/{tenantId}/.well-known/openid-configuration`, see the [ID token guide](https://developers.worksmobile.com/en/docs/auth-oidc)), the format of `scope` in the token answer (Gori accepts space or comma separated) and which `id_token` claims arrive.
- [ ] Try `code_challenge` on the authorize request. PKCE is not documented, so `pkce` stays `false` until then.
- [ ] Call both tools with `me` as the user id (the docs say only "some operations" accept it).
- [ ] Confirm `default` works as a task category id.
- [ ] Force a refresh failure and record its shape (Gori takes `invalid_grant`).
- [ ] Check whether recurring events come back expanded into instances or as one event with `recurrence`.
- [ ] Check whether one registered app serves users of another Naver Works company.
