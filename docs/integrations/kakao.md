# Setting up Kakao

Kakao Login connects a person's Kakao account for the profile and KakaoTalk calendar tools. Kakao renames console menus from time to time: if a label below has moved, look for the same setting under the app's Kakao Login product.

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)), and a Kakao Developers account at [developers.kakao.com](https://developers.kakao.com). This is separate from the Kakao Search integration, which uses a REST API key for place search.

1. **Create the app.** In Kakao Developers, create an application (or open an existing one).
2. **Turn on Kakao Login.** Under **Kakao Login**, switch it on.
3. **Register the redirect URI.** Under Kakao Login's redirect URIs, add the one shown on Gori's Kakao **Integration** page: `<GORI_PUBLIC_URL>/v1/oauth/callback`, exactly. A different scheme, host or path makes the sign-in fail.
4. **Turn on the client secret.** Under **Kakao Login** security settings, generate a client secret and set it to **Enabled**. Gori's client ID is the app's **REST API key**; its client secret is that secret.
5. **Choose the consent items.** Under **Consent items**, set the nickname (`profile_nickname`) and, if you want it, the profile image (`profile_image`). For the KakaoTalk calendar tools (reads and event writes) set `talk_calendar`; for `kakao.send_to_me` set `talk_message`; for `kakao.list_friends` set `friends`, and `kakao.send_to_friends` needs both `talk_message` and `friends`. Kakao restricts `talk_calendar` and the friends and message items until it reviews the app, so request that review (with a screencast of the use) before relying on them. Consent items the app does not have cannot be granted: those calls answer `409 connection_scope_missing`.
6. **Enter the app in Gori.** Open the dashboard's **Integrations** page, then **Kakao**, and choose Configure. Enter the REST API key as the client ID, the client secret, and tick `profile_image`, `talk_calendar`, `talk_message` and `friends` as needed (`profile_nickname` is always requested). From a shell, `npm run admin -- oauth provider set kakao --client-id <rest api key> --scopes profile_image,talk_calendar,talk_message,friends` does the same; it reads the secret from a hidden prompt or stdin. The secret is write-only.
7. **Check its access.** Kakao is public unless `gori.config.js` makes it `private` (see [Integration access](../operations.md#integration-access)).
8. **Test.** Until Kakao approves the app, only the app's team members can sign in. On a workspace's Kakao page, choose Connect, sign in to Kakao and approve. The account appears under its nickname. With a workspace key, call `kakao.get_profile` (`POST /v1/tools/kakao.get_profile/execute` with `{}`, or the MCP tool `kakao_get_profile`); a `200` with the nickname means the setup works.

## Running it

Tokens refresh automatically. When a person revokes access, or Kakao rejects the token, calls fail with `409 connection_expired` and the connection shows "Needs reconnecting"; connecting again restores it. Disconnecting in Gori unlinks the app from the person's Kakao account (best effort). Kakao's limits answer `429 provider_rate_limited`; Gori's own per-minute limit is `kakao` in `GORI_RATE_LIMITS`.
