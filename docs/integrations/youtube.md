# Setting up YouTube

YouTube uses the same Google app and accounts as [Gmail](gmail.md): it has no app of its own. Follow the Gmail guide's Google Cloud steps, with these YouTube parts:

1. **Enable YouTube Data API v3** in the Google Cloud project.
2. **Add the scopes** on the consent screen and tick them on Gori's Google app: `youtube.readonly` for the read tools, and `youtube.force-ssl` for the write tools and comment reads. Both are sensitive scopes: publishing the app needs Google's verification.
3. **Connect an account.** On the workspace's **Integrations** tab open YouTube, choose **Connect account**, tick the permissions and approve. Connecting one Google account to Gmail and to YouTube makes two connections, each on its own page.
4. **Test.** Call `youtube.list_my_videos`, or `youtube.search_videos` with a query.

## Quota

YouTube's daily quota is 10,000 units per Google Cloud project, shared by every workspace that connects through the Gori app. A search costs 100 units, each write 50, and most other calls 1 to 3. A refusal for quota answers `429 provider_rate_limited`. See it under the YouTube Data API v3's Quotas tab. Limit calls per workspace with `GORI_RATE_LIMITS=youtube:<n>` (see [configuration](../configuration.md)), or let a workspace use its own Google app and quota (see [Gmail](gmail.md#a-workspaces-own-google-app)).
