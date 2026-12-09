// The startup config: the integrations this deployment runs and who may use them (docs/configuration.md, "Startup config").
// Node reads it at startup, Wrangler bundles it into the Worker, and the Docker image reads /app/gori.config.js.
//   defaultAccess  'public' (every workspace, the default) or 'private' (nobody, the operator key included)
//   mcp            the access of custom MCP servers; defaultAccess when omitted
//   integrations   integration objects, or { integration, access } to override defaultAccess for one
import builtIn from '@gorihq/integrations';

export default {
  integrations: builtIn,
};
