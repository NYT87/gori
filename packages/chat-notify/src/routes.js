// The dashboard routes (core plugins.js `routes.dashboard`): a workspace's chat destinations. Members of the workspace only, like the
// neighbouring webhook routes; another workspace's destination is never read, tested or deleted through this one's path.
import { AdminError, authorize } from '@gorihq/core/admin';
import { opensWorkspace, permits } from '@gorihq/core/plugins';
import { MAX_DESTINATIONS } from './store.js';

const LABEL_MAX = 100;
const SECRET_MAX = 2048;

// The same membership check the admin service makes (404 for a workspace the member is not on, whether or not it exists), then the action.
async function allow({ principal, store }, action, workspaceId) {
  if (principal.kind === 'member') {
    if (
      !(await store.isMember(workspaceId, principal.userId)) &&
      !(await opensWorkspace(principal, workspaceId, store))
    )
      throw new AdminError('workspace_not_found', 'Workspace not found');
    authorize(principal, action, { workspaceId });
    if (!(await permits(principal, action, workspaceId, store)))
      throw new AdminError('forbidden', 'Not allowed to perform this action');
    return;
  }
  authorize(principal, action);
  if (!(await store.getWorkspace(workspaceId)))
    throw new AdminError('workspace_not_found', 'Workspace not found');
}

// Only the end of a secret, never enough to use it.
const mask = (value) =>
  value.length >= 12 ? `••••${value.slice(-4)}` : '••••';

export function routes({ apps, test }) {
  const byId = new Map(apps.map((app) => [app.id, app]));
  const view = (destination) => ({
    id: destination.id,
    app: destination.app,
    label: destination.label,
    secrets: destination.preview,
    created_at: destination.created_at,
  });
  const record = (ctx, workspaceId, action, destination) =>
    ctx.store.recordAuditEvent({
      workspaceId,
      action,
      targetId: destination.id,
      actor: ctx.principal.actor,
      details: { app: destination.app, label: destination.label },
    });

  return [
    // The apps this deployment offers (with the fields each asks for, in both languages) and the workspace's destinations.
    [
      'GET',
      'workspaces/:id/chat',
      async (ctx) => {
        await allow(ctx, 'chat.read', ctx.params.id);
        return {
          apps: apps.map(({ id, name, credentials }) => ({
            id,
            name,
            credentials,
          })),
          limit: MAX_DESTINATIONS,
          destinations: (
            await ctx.store.chatListDestinations(ctx.params.id)
          ).map(view),
        };
      },
    ],
    [
      'POST',
      'workspaces/:id/chat/destinations',
      { body: true },
      async (ctx) => {
        const workspaceId = ctx.params.id;
        await allow(ctx, 'chat.set', workspaceId);
        const { app, label, secrets, ...extra } = ctx.body ?? {};
        const chat = byId.get(app);
        if (Object.keys(extra).length || !chat)
          throw new AdminError(
            'invalid_input',
            `Body must be { app, label, secrets }; app is one of: ${[...byId.keys()].join(', ')}`,
          );
        if (
          typeof label !== 'string' ||
          !label.trim() ||
          label.length > LABEL_MAX ||
          /[\u0000-\u001f\u007f]/.test(label)
        )
          throw new AdminError(
            'invalid_input',
            `label must be 1-${LABEL_MAX} characters without control characters`,
          );
        const names = chat.credentials.map((field) => field.name);
        if (
          secrets === null ||
          typeof secrets !== 'object' ||
          Array.isArray(secrets) ||
          Object.keys(secrets).length !== names.length ||
          names.some(
            (name) =>
              typeof secrets[name] !== 'string' ||
              !secrets[name].trim() ||
              secrets[name].length > SECRET_MAX,
          )
        )
          throw new AdminError(
            'invalid_input',
            `secrets must have exactly: ${names.join(', ')}`,
          );
        const clean = Object.fromEntries(
          names.map((name) => [name, secrets[name].trim()]),
        );
        try {
          chat.validate(clean);
        } catch (error) {
          if (error instanceof RangeError)
            throw new AdminError('invalid_input', error.message);
          throw error;
        }
        const created = await ctx.store.chatAddDestination(workspaceId, {
          app,
          label: label.trim(),
          secrets: clean,
          preview: Object.fromEntries(
            names.map((name) => [name, mask(clean[name])]),
          ),
        });
        if (!created)
          throw new AdminError(
            'destination_limit_reached',
            `A workspace has at most ${MAX_DESTINATIONS} chat destinations`,
            409,
          );
        await record(ctx, workspaceId, 'chat.destination.create', created);
        return view(created);
      },
    ],
    [
      'DELETE',
      'workspaces/:id/chat/destinations/:destinationId',
      async (ctx) => {
        await allow(ctx, 'chat.set', ctx.params.id);
        const removed = await ctx.store.chatDeleteDestination(
          ctx.params.id,
          ctx.params.destinationId,
        );
        if (!removed)
          throw new AdminError(
            'destination_not_found',
            'Chat destination not found',
            404,
          );
        await record(ctx, ctx.params.id, 'chat.destination.delete', {
          id: ctx.params.destinationId,
          ...removed,
        });
        return new Response(null, {
          status: 204,
          headers: { 'cache-control': 'no-store' },
        });
      },
    ],
    // Sends a test message at once. The answer is { ok } or { ok: false, error: <short code> }, never the provider's reply.
    [
      'POST',
      'workspaces/:id/chat/destinations/:destinationId/test',
      async (ctx) => {
        await allow(ctx, 'chat.set', ctx.params.id);
        return test(ctx);
      },
    ],
  ];
}
