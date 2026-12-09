// The integrations an admin can switch on, and the kind of credential each one takes (built from the installed list, catalog.js):
//   platform_key   the admin may enter a platform key; a workspace uses it or its own
//   own_key_only   every workspace enters its own key (OpenDART's terms forbid sharing one)
//   oauth          accounts are connected through the platform's OAuth app (oauth_providers); `provider` names the OAuth provider
//                  an integration borrows (Gmail and YouTube use Google's accounts and app), otherwise it is the integration's own id
//   custom_mcp     the workspace's own remote MCP servers (custom-mcp.js): members add them; no key choice
import { integrations } from './catalog.js';

export { integrations };

export const isIntegration = id => typeof id === 'string' && Object.hasOwn(integrations, id);
// The OAuth provider an oauth integration connects through: the one it borrows, else its own id. null for any other kind.
export const oauthProviderOf = id => (isIntegration(id) && integrations[id].kind === 'oauth' ? integrations[id].provider ?? id : null);
// The integrations whose accounts are connected through this OAuth provider (google: gmail and youtube).
export const integrationsUsing = provider => Object.keys(integrations).filter(id => oauthProviderOf(id) === provider);
