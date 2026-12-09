// Preloaded by `npm test` (--import): installs the built-in integrations, as the server and the Worker do at startup.
import builtIn from '@gorihq/integrations';
import { useIntegrations } from '../src/catalog.js';

useIntegrations(builtIn);
