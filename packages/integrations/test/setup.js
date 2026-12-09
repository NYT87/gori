// Preloaded by `npm test` (--import): installs the built-in integrations into core, as the server and the Worker do at startup.
import { useIntegrations } from '@gorihq/core/catalog';
import builtIn from '../src/index.js';

useIntegrations(builtIn);
