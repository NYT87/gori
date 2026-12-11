// The installed integrations' OAuth providers (catalog.js). Endpoints are fixed https URLs from the integration: an admin configures
// an app (client id, secret, scopes) for a provider listed here and cannot point Gori at an address of their own choosing.
import { oauthProviders } from '../catalog.js';

export { oauthProviders };

// The scopes always requested, to identify the account.
export const baseScopesOf = (provider) =>
  oauthProviders[provider].baseScopes ?? ['openid', 'email'];

export const isOAuthProvider = (name) =>
  typeof name === 'string' && Object.hasOwn(oauthProviders, name);

// Validates scopes against the provider's allowed list and always includes the base scopes needed to identify the account.
export function parseScopes(provider, scopes) {
  if (!isOAuthProvider(provider))
    throw new TypeError(
      `Unknown provider; expected one of: ${Object.keys(oauthProviders).join(', ')}`,
    );
  if (!Array.isArray(scopes))
    throw new TypeError('scopes must be an array of strings');
  const { allowedScopes } = oauthProviders[provider];
  for (const scope of scopes) {
    if (typeof scope !== 'string' || !allowedScopes.includes(scope))
      throw new TypeError(
        `Scope not allowed for ${provider}: ${String(scope).slice(0, 100)}`,
      );
  }
  return [...new Set([...baseScopesOf(provider), ...scopes])];
}

// A provider's `shop` (catalog.js): the value that becomes the first label of its hosts. Returns the value when it is a DNS label of
// lower-case letters, digits and hyphens (never a dot, so it cannot leave the provider's domain) that also matches the integration's
// pattern; null otherwise, and for a provider with no shop.
export function shopOf(provider, value) {
  const { shop } = oauthProviders[provider] ?? {};
  return shop &&
    typeof value === 'string' &&
    /^[a-z0-9][a-z0-9-]{0,62}$/.test(value) &&
    new RegExp(shop.pattern).test(value)
    ? value
    : null;
}
