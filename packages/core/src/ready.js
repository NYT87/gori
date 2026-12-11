import { integrations } from './catalog.js';

// The integrations a workspace can run a tool of right now, for tool listings: a key integration with a key the workspace would use
// (its chosen source only, as credentialRef decides), an OAuth integration with a connection of this end user (`userId`, '' for the
// workspace accounts) in any state, so one that needs reconnecting still counts and its call says so. Keyless integrations and custom
// MCP servers are always in the set. A fixed four reads, whatever the number of tools.
export async function readyIntegrations({ store, workspaceId, userId }) {
  const [platform, own, choices, connections] = await Promise.all([
    store.listIntegrations(),
    store.listProviderCredentials(workspaceId),
    store.listWorkspaceIntegrations(workspaceId),
    store.listConnections(workspaceId, { userId }),
  ]);
  const platformKeys = new Set(
    platform
      .filter((row) => row.platform_configured)
      .map((row) => row.provider),
  );
  const ownKeys = new Set(own.map((row) => row.provider));
  const source = new Map(choices.map((row) => [row.provider, row.key_source]));
  const connected = new Set(connections.map((row) => row.integration));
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
