import { integrations } from './catalog.js';
import { isSettled } from './connections.js';

// The integrations a workspace can run a tool of right now, for tool listings: a key integration with a key the workspace would use
// (its chosen source only, as credentialRef decides), an OAuth integration with a settled connection of this end user (`userId`, '' for
// the workspace accounts), so one that needs reconnecting still counts and its call says so, made through the workspace's own app or a
// Gori app that is still enabled (oauth/apps.js appFor). Keyless integrations and custom MCP servers are always in the set. A fixed five
// reads, whatever the number of tools.
export async function readyIntegrations({ store, workspaceId, userId }) {
  const [platform, own, choices, connections, apps] = await Promise.all([
    store.listIntegrations(),
    store.listProviderCredentials(workspaceId),
    store.listWorkspaceIntegrations(workspaceId),
    store.listConnections(workspaceId, { userId }),
    store.listOAuthProviders(),
  ]);
  const platformKeys = new Set(
    platform
      .filter((row) => row.platform_configured)
      .map((row) => row.provider),
  );
  const ownKeys = new Set(own.map((row) => row.provider));
  const source = new Map(choices.map((row) => [row.provider, row.key_source]));
  const enabled = new Set(
    apps.filter((app) => app.enabled).map((app) => app.provider),
  );
  const connected = new Set(
    connections
      .filter(
        (row) =>
          isSettled(row) &&
          (row.oauth_app === 'workspace' || enabled.has(row.provider)),
      )
      .map((row) => row.integration),
  );
  return new Set(
    Object.entries(integrations)
      .filter(([id, { kind }]) => {
        if (kind === 'oauth') return connected.has(id);
        if (kind !== 'platform_key' && kind !== 'own_key_only') return true;
        const chosen = source.get(id);
        return (
          (chosen !== 'platform' && ownKeys.has(id)) ||
          (chosen !== 'own' && platformKeys.has(id))
        );
      })
      .map(([id]) => id),
  );
}
