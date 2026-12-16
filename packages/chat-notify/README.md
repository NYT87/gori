# @gorihq/chat-notify

A [Gori](https://github.com/NYT87/gori) plugin that posts to Slack, Discord or Telegram when a write waits for a member's approval, so a member sees it without watching the dashboard or their email. The message names the workspace, the tool, the label of the saved key and the review link; never what the call would send. Owner approvals (a bearer link) are never posted.

```sh
npm install @gorihq/chat-notify
```

```js
// gori.config.js
import builtIn from '@gorihq/integrations';
import chatNotify, { slack, discord, telegram } from '@gorihq/chat-notify';

export default {
  integrations: builtIn,
  plugins: [chatNotify({ channels: [slack, discord, telegram] })],
};
```

- **Opt in.** Listing the plugin is all a Node, Docker or Worker deployment needs for the routes and the **Chat alerts** page of the member dashboard (the Docker image contains the package). With no `plugins` nothing changes.
- **Destinations.** A workspace's members add them on the dashboard: an app, a label and the app's secrets (a Slack or Discord incoming webhook URL, or a Telegram bot token and chat id). Secrets are sealed with `GORI_ENCRYPTION_KEYS`, shown masked and never logged. Up to 10 per workspace. Routes and errors: [API](../../docs/api.md#chat-alerts).
- **Sending.** `https` only, public hosts only (checked when saved and again when sent), no redirect followed, a 10-second timeout, the provider's answer discarded. A failed send is retried every minute until the approval expires. One message per batch of waiting writes.
- **Migrations.** Two tables (`chat_destinations`, `chat_outbox`) in `migrations/`. Node and Docker apply them at startup. On the Worker, D1 takes one migrations folder: `node packages/storage/scripts/assemble-migrations.js <output-dir> node_modules/@gorihq/chat-notify/migrations` and point `migrations_dir` at it.
- **Key rotation.** `credential rotate` covers core's tables; this plugin re-seals its own destinations under the primary key on its next background run. Keep the old key until `SELECT COUNT(*) FROM chat_destinations WHERE key_id <> '<new id>'` is 0.

Set up and operation: [Configuration](../../docs/configuration.md#plugins). Interface: [Plugins](../../docs/development.md#plugins).
