// The kit for writing a Gori integration. The contract itself is documented in the header of @gorihq/core's catalog module
// (packages/core/src/catalog.js); every check here is core's own startup check, so what passes here passes at startup.
import { CONTRACT, checkIntegrations } from '@gorihq/core/catalog';

export { CONTRACT };

// Runs core's startup checks on one integration and throws core's error on the first problem.
export function checkIntegration(integration) {
  checkIntegrations([integration]);
}

// Checks the integration when its module loads and returns it unchanged: `export default defineIntegration({ ... })`.
export function defineIntegration(integration) {
  checkIntegration(integration);
  return integration;
}
