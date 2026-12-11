# Setting up Naver

Naver Login connects a person's Naver account for the profile tool and the calendar event tool. The Naver Developers console is at [developers.naver.com](https://developers.naver.com).

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)).

1. **Register an application.** In Naver Developers, choose **Application**, then **Register Application**, and add the **Naver Login** API, plus the **Calendar** API for `naver.create_calendar_event` (without it that tool fails with `502 provider_error`).
2. **Choose the profile items.** Naver has no scope parameter: the items `naver.get_profile` can return (name, email, nickname, gender, age, birthday, birth year, profile image, mobile number) are set here, as required or optional. The account id is always returned. An item you leave out comes back as `null`.
3. **Register the callback URL.** Add the one shown on Gori's Naver **Integration** page: `<GORI_PUBLIC_URL>/v1/oauth/callback`, exactly. Under the app's service environment, add the web service URL (`GORI_PUBLIC_URL`) too.
4. **Enter the app in Gori.** Open the dashboard's **Integrations** page, then **Naver**, and choose Configure. Enter the application's Client ID and Client Secret; there are no permissions to tick. From a shell, `npm run admin -- oauth provider set naver --client-id <client id>` does the same; it reads the secret from a hidden prompt or stdin.
5. **Check its access.** Naver is public unless `gori.config.js` makes it `private` (see [Integration access](../operations.md#integration-access)).
6. **Test.** While the app is in development status, only the members listed on the app can sign in; ask Naver to review it to open it to everyone. On a workspace's Naver page, choose Connect, sign in to Naver and approve. With a workspace key, call `naver.get_profile` (or the MCP tool `naver_get_profile`); a `200` with the account id means the setup works.

## Running it

Tokens refresh automatically. When a person removes the app from their Naver account or Naver rejects the token, calls fail with `409 connection_expired` and the connection shows "Needs reconnecting". Disconnecting in Gori revokes the grant at Naver (best effort). Gori's own per-minute limit is `naver` in `GORI_RATE_LIMITS`.
