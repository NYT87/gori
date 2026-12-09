// Operator CLI entry point.
//   npm run admin -- <command>        docker compose exec gori node apps/server/src/admin.js <command>
import { runCli } from './admin-cli.js';

process.exitCode = await runCli(process.argv.slice(2));
