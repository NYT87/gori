// `plugins` in the startup config (gori.config.js) reach the server, its handler and the admin CLI; the `plugins` option still works and merges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import builtIn from '@gorihq/integrations';
import { useIntegrations } from '@gorihq/core/catalog';
import { usePlugins } from '@gorihq/core/plugins';
import { generateKey } from '@gorihq/storage/crypto';
import { startServer } from '../src/start.js';
import { runCli } from '../src/admin-cli.js';

const ADMIN = 'a'.repeat(40);
const dart = builtIn.find((integration) => integration.id === 'dart');
// A plugin with a store method and an admin route that answers it: proof that its `store.extend` ran on the server's store.
const probe = (name, value) => ({
  name,
  store: { extend: () => ({ [`${name}Value`]: () => value }) },
  routes: {
    admin: [['GET', name, ({ store }) => ({ value: store[`${name}Value`]() })]],
  },
});

test('startServer installs the config plugins and the plugins option together', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gori-config-plugins-'));
  const env = {
    PORT: '0',
    GORI_API_KEY: 'operator-key-that-is-long-enough-0000',
    GORI_ADMIN_KEY: ADMIN,
    GORI_STORAGE: 'sqlite',
    GORI_SQLITE_PATH: join(dir, 'gori.sqlite'),
    GORI_ENCRYPTION_KEYS: `k1:${generateKey()}`,
  };
  const before = { ...process.env };
  Object.assign(process.env, env);
  let server;
  t.after(() => {
    server?.close();
    for (const name of Object.keys(env))
      if (name in before) process.env[name] = before[name];
      else delete process.env[name];
    usePlugins([]);
    useIntegrations(builtIn);
    rmSync(dir, { recursive: true, force: true });
  });
  // The same name in the config and the option is a mistake, caught before a port opens.
  await assert.rejects(
    () =>
      startServer({
        config: { integrations: [dart], plugins: [probe('one', 1)] },
        plugins: [probe('one', 1)],
      }),
    /Storage initialization failed|duplicate plugin/,
  );
  server = await startServer({
    config: { integrations: [dart], plugins: [probe('one', 1)] },
    plugins: [probe('two', 2)],
  });
  if (!server.listening) await once(server, 'listening');
  const ask = async (name) =>
    (
      await fetch(
        `http://127.0.0.1:${server.address().port}/v1/admin/${name}`,
        { headers: { authorization: `Bearer ${ADMIN}` } },
      )
    ).json();
  assert.deepEqual(await ask('one'), { value: 1 });
  assert.deepEqual(await ask('two'), { value: 2 });
});

test('the admin CLI opens the store with the config plugins', async () => {
  const seen = [];
  const code = await runCli(['workspace', 'list'], {
    env: {},
    out: () => {},
    err: () => {},
    startup: { integrations: [dart], plugins: [probe('one', 1)] },
    openStore: async (_env, options) => {
      seen.push(options);
      return null;
    },
  });
  // No storage: the CLI stops after opening, which is all this checks.
  assert.equal(code, 1);
  assert.equal(seen.length, 1);
  assert.equal(typeof seen[0].extend, 'function');
  assert.deepEqual(Object.keys(seen[0].extend({}, {})), ['oneValue']);
  assert.deepEqual(seen[0].migrations, []);
  // With no plugins listed the options are empty, as before.
  await runCli(['workspace', 'list'], {
    env: {},
    out: () => {},
    err: () => {},
    startup: { integrations: [dart] },
    openStore: async (_env, options) => {
      seen.push(options);
      return null;
    },
  });
  assert.equal(seen[1].extend, undefined);
});
