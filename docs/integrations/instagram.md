# Setting up Instagram

Instagram uses the Instagram API with Instagram Login. It works only with Instagram **Business** and **Creator** accounts (a personal account can switch to one in the Instagram app's settings, free); no Facebook Page is needed. Meta renames console menus from time to time: if a label below has moved, look for the same setting under the Instagram product.

**What you need first:** a deployment with storage, `GORI_ENCRYPTION_KEYS` and `GORI_PUBLIC_URL` set (see [OAuth connections](../operations.md#oauth-connections)), and a Meta developer account at [developers.facebook.com](https://developers.facebook.com).

1. **Create the Meta app.** In the Meta developer console, create an app and choose the type **Business**. Add the **Instagram** product and choose **API setup with Instagram login**.
2. **Register the redirect URI.** Under the Instagram product's **Business login settings**, add the redirect URI shown on Gori's Instagram **Integration** page: `<GORI_PUBLIC_URL>/v1/oauth/callback`, exactly, with `https`. A different scheme, host or path makes the sign-in fail with Meta's "invalid redirect URI" page.
3. **Copy the app's credentials.** The same page shows the **Instagram app ID** and **Instagram app secret**. These are Gori's client ID and secret. They are not the Meta app's own App ID and secret, which do not work with Instagram Login.
4. **Choose the permissions.** Gori uses four. `instagram_business_basic` is always requested (profile and posts). `instagram_business_manage_comments` enables the five comment tools (two reads, reply, hide and delete). `instagram_business_manage_insights` enables the two insights tools. `instagram_business_content_publish` enables `instagram.create_post` and needs Meta app review. Leave a permission out and its tools answer `409 connection_scope_missing`.
5. **Enter the app in Gori.** Open the dashboard's **Integrations** page, then **Instagram**, and choose Configure. Enter the Instagram app ID and secret and tick the extra permissions you chose. From a shell, `npm run admin -- oauth provider set instagram --client-id <instagram app id> --scopes instagram_business_manage_comments,instagram_business_manage_insights,instagram_business_content_publish` does the same; it reads the secret from a hidden prompt or stdin. The secret is write-only.
6. **Check its access.** Instagram is public unless `gori.config.js` makes it `private` (see [Integration access](../operations.md#integration-access)).
7. **Test with your own account.** Until Meta approves the app (step 9), only people with a role on the Meta app can connect. In the Meta app's **App roles**, add the Instagram account as an **Instagram tester**; the account owner accepts the invitation in the Instagram app or on instagram.com (settings, **Apps and websites**, **Tester invites**). Then, on a workspace's Instagram page, choose Connect, sign in to Instagram and approve. The account appears with its username as its label.
8. **Check from an agent.** With a workspace key, call `instagram.get_profile` (`POST /v1/tools/instagram.get_profile/execute` with `{}`, or the MCP tool `instagram_get_profile`). A `200` with the username means the setup works.
9. **Go live for everyone.** For accounts without a role on the app, Meta requires **Advanced Access** for each permission, through **App Review**, and **Business Verification** of the business behind the app. Review takes days to weeks, so start it early. Meta asks for a privacy policy URL, a data-deletion URL or callback (instructions for how a person asks you to delete their data are accepted), an app icon, and a screencast of each permission in use: record signing in through Gori, then an agent calling the profile, comments and insights tools. Once approved, switch the Meta app to **Live**.

## A workspace's own Meta app

A workspace can bring its own Instagram app, for its own name on the consent screen and its own review, the same way as Google: open Instagram from the workspace's **Integrations** tab and, under OAuth apps, enter its Instagram app ID, secret and permissions. Register the same redirect URI in that app.

## Running it



- Tokens last 60 days. Gori renews one when a call finds fewer than 30 days left, so an account in use never expires. An account no agent uses for 60 days must be connected again.
- When a person removes Gori in Instagram's settings (**Apps and websites**) or changes their password, the next call fails with `409 connection_expired` and the connection shows "Needs reconnecting" (`status_reason` `token_rejected`). Connecting the account again restores it.
- Disconnecting in Gori deletes the connection only: Instagram has no way for an app to revoke access. To end it at Instagram too, the person removes Gori under **Apps and websites**.
- Meta limits calls per app and account over 24 hours, in proportion to the account's reach. A refused call, a read or a write (including the publishing limit), answers `429 provider_rate_limited`; Gori's own per-minute limit is `instagram` in `GORI_RATE_LIMITS`.
- Insights can lag up to 48 hours, and not every metric exists for every kind of post.

## Troubleshooting



| What you see                                                   | Cause                                                                                      | Fix                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Meta's page says the redirect URI is invalid                   | The URI in Business login settings differs from Gori's                                     | Copy it from Gori's Instagram page, exactly                                         |
| Meta says the app is not available or the user is not a tester | The app is not approved and the account has no role                                        | Add the account as an Instagram tester (step 7), or finish App Review (step 9)      |
| The sign-in returns "failed"                                   | Wrong credentials (the Meta App ID instead of the Instagram app ID), or a personal account | Re-enter the Instagram app ID and secret; switch the account to Business or Creator |
| `409 connection_scope_missing` on comment or insights tools    | The permission was not ticked, or the account connected before it was                      | Tick it on the Instagram page, then connect the account again                       |
| `403 integration_not_enabled`                                  | Instagram is private                                                                       | Make it public in `gori.config.js` and restart or redeploy                          |
