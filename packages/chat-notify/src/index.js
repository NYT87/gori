// @gorihq/chat-notify: a Gori plugin (core plugins.js) that posts to Slack, Discord or Telegram when a write waits for a member's
// approval. A deployment opts in by listing it in gori.config.js:
//   plugins: [chatNotify({ channels: [slack, telegram] })]
// A workspace then adds destinations on the dashboard (or through the routes in docs/api.md). Web APIs only: the Worker loads it too.
import { hasOlderPendingApproval } from '@gorihq/core/approvals';
import { AdminError } from '@gorihq/core/admin';
import { discord, slack, telegram } from './apps.js';
import { routes } from './routes.js';
import { CLAIM_MS, extend, RETRY_MS } from './store.js';

export { discord, slack, telegram };

// The migration folder, found from this file. A bundler (the Worker's) may leave import.meta.url unusable; the Worker never reads
// it: D1 applies migrations through Wrangler (docs/development.md, "Plugins"), so an unresolvable folder is an empty list there.
const migrations = () => {
  try {
    return [new URL('../migrations/', import.meta.url)];
  } catch {
    return [];
  }
};

const ID = /^[a-z][a-z0-9_]*$/;

// `channels`: the chat apps this deployment offers (at least one). `fetch`: for the dashboard's test send (default: the global one).
export function chatNotify({ channels, fetch: fetcher } = {}) {
  if (!Array.isArray(channels) || !channels.length)
    throw new TypeError(
      'chatNotify needs channels: [slack, discord, telegram]',
    );
  const ids = new Set();
  for (const app of channels) {
    if (
      !ID.test(app?.id ?? '') ||
      ids.has(app.id) ||
      typeof app.send !== 'function' ||
      typeof app.validate !== 'function' ||
      !app.credentials?.length
    )
      throw new TypeError(`Invalid or duplicate chat app: ${app?.id}`);
    ids.add(app.id);
  }
  const byId = new Map(channels.map((app) => [app.id, app]));

  // Sends one message to one destination: { ok } or { ok: false, error }. The secrets exist only inside this call.
  const deliver = (send, destination, message) =>
    byId.get(destination.app).send({
      message,
      secrets: destination.secrets,
      fetch: send ?? fetcher ?? fetch,
    });

  async function notify(event) {
    // An owner's approval has no `url` (core never gives one): nothing to post, and nowhere safe to post it.
    if (event.approver !== 'members' || !event.url) return;
    const { store, workspaceId } = event;
    const listed = await store.chatListDestinations(workspaceId);
    if (!listed.length) return;
    if (await hasOlderPendingApproval(store, workspaceId, event.approvalId))
      return;
    const workspace = await store.getWorkspace(workspaceId);
    const message = {
      workspaceName: workspace?.name,
      toolId: event.toolId,
      connectionLabel: event.connectionLabel,
      url: event.url,
    };
    await Promise.all(
      listed.map(async ({ id }) => {
        let result;
        try {
          const destination = await store.chatGetDestination(workspaceId, id);
          // Gone, or its app is no longer offered by this deployment: nothing to send to.
          if (!destination || !byId.has(destination.app)) return;
          result = await deliver(event.fetch, destination, message);
        } catch (error) {
          result = { ok: false, error: error?.name ?? 'Error' };
        }
        if (result.ok) return;
        event.log(`chat_send_failed error=${result.error}`);
        // Caught here, so a destination deleted meanwhile does not cut off the other sends.
        try {
          await store.chatEnqueue({
            workspaceId,
            destinationId: id,
            approvalId: event.approvalId,
            toolId: event.toolId,
            connectionLabel: event.connectionLabel,
            url: event.url,
            expiresAt: event.expiresAt,
          });
        } catch (error) {
          event.log(`chat_enqueue_failed error=${error?.name ?? 'Error'}`);
        }
      }),
    );
  }

  // Seals old-key destinations with the primary key, drops outbox rows that no longer matter, then retries the due ones.
  async function background({ store, fetch: send, now, log }) {
    const nowIso = new Date(now).toISOString();
    const { resealed, failed } = await store.chatReseal();
    if (failed) log(`chat_reseal_failed count=${failed}`);
    await store.chatDropStale(nowIso);
    const rows = await store.chatClaim({
      nowIso,
      untilIso: new Date(now + CLAIM_MS).toISOString(),
    });
    let sent = 0;
    // Side by side, so a batch of slow sends ends well inside its claim and no other instance takes the rows again.
    await Promise.all(
      rows.map(async (row) => {
        let result;
        try {
          const destination = await store.chatGetDestination(
            row.workspace_id,
            row.destination_id,
          );
          if (!destination || !byId.has(destination.app)) {
            await store.chatSent(row.id);
            return;
          }
          result = await deliver(send, destination, {
            workspaceName: (await store.getWorkspace(row.workspace_id))?.name,
            toolId: row.tool_id,
            connectionLabel: row.connection_label,
            url: row.url,
          });
        } catch (error) {
          result = { ok: false, error: error?.name ?? 'Error' };
        }
        if (result.ok) {
          sent += 1;
          await store.chatSent(row.id);
        } else {
          log(`chat_send_failed error=${result.error}`);
          await store.chatRetryLater(
            row.id,
            new Date(now + RETRY_MS).toISOString(),
          );
        }
      }),
    );
    return { sent, retried: rows.length - sent, resealed };
  }

  async function test(ctx) {
    const destination = await ctx.store
      .chatGetDestination(ctx.params.id, ctx.params.destinationId)
      .catch(() => {
        throw new AdminError(
          'destination_unavailable',
          'The saved secrets cannot be read; add the destination again',
          409,
        );
      });
    if (!destination || !byId.has(destination.app))
      throw new AdminError(
        'destination_not_found',
        'Chat destination not found',
        404,
      );
    const workspace = await ctx.store.getWorkspace(ctx.params.id);
    return deliver(undefined, destination, {
      test: true,
      workspaceName: workspace?.name,
    });
  }

  return {
    name: 'chat',
    store: {
      extend,
      get migrations() {
        return migrations();
      },
    },
    actions: { member: ['chat.read', 'chat.set'] },
    routes: { dashboard: routes({ apps: channels, test }) },
    // The screen lives with the dashboard's own files (apps/dashboard/public/js/chat-notify.js), so every deployment serves it.
    dashboard: { member: ['/dashboard/js/chat-notify.js'] },
    notify,
    background,
  };
}

export default chatNotify;
