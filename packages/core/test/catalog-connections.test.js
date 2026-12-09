// Core's connection resolver against the built-in tools' scopes (moved from the Gmail and YouTube tests with the integrations).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tools } from '../src/tools.js';
import { scriptedFetcher, jsonResponse } from './oauth-helpers.js';

const FORCE_SSL = 'https://www.googleapis.com/auth/youtube.force-ssl';

test('a Gmail write tool on a connection without its scope is connection_scope_missing', async () => {
  const { createConnectionResolver } = await import('../src/connections.js');
  const { tools } = await import('../src/tools.js');
  const { GMAIL, fakeStore } = await import('./oauth-helpers.js');
  const store = fakeStore();
  await store.upsertConnection({ workspaceId: 'w1', provider: 'google', label: 'work', accountRef: 'w@x', scopes: ['openid', 'email', GMAIL], tokens: { accessToken: 'a', refreshToken: 'r', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } });
  const resolve = id => createConnectionResolver({ store, env: {}, workspaceId: 'w1', fetcher: scriptedFetcher(() => jsonResponse({})), log: () => {} }).resolve(tools.find(tool => tool.id === id).connection);
  for (const id of ['gmail.send_email', 'gmail.forward_message', 'gmail.trash_message']) assert.deepEqual(await resolve(id), { ok: false, status: 409, error: 'connection_scope_missing' }, id);
});

test('forward on a connection with gmail.send but not gmail.readonly is connection_scope_missing and calls nothing', async () => {
  const { createConnectionResolver } = await import('../src/connections.js');
  const { tools } = await import('../src/tools.js');
  const { fakeStore } = await import('./oauth-helpers.js');
  const store = fakeStore();
  await store.upsertConnection({ workspaceId: 'w1', provider: 'google', label: 'work', accountRef: 'w@x', scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send'], tokens: { accessToken: 'a', refreshToken: 'r', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } });
  const fetcher = scriptedFetcher(() => jsonResponse({}));
  const out = await createConnectionResolver({ store, env: {}, workspaceId: 'w1', fetcher, log: () => {} }).resolve(tools.find(tool => tool.id === 'gmail.forward_message').connection);
  assert.deepEqual(out, { ok: false, status: 409, error: 'connection_scope_missing' });
  assert.equal(fetcher.calls.length, 0);
});

test('the YouTube write tools need force-ssl, are write with approval none, and carry the annotation ruling', async () => {
  const soft = ['youtube.create_playlist', 'youtube.add_playlist_item', 'youtube.rate_video', 'youtube.post_comment', 'youtube.reply_to_comment'];
  const hard = ['youtube.update_playlist', 'youtube.delete_playlist', 'youtube.delete_playlist_item', 'youtube.update_video', 'youtube.delete_video', 'youtube.delete_comment', 'youtube.moderate_comment'];
  for (const id of [...soft, ...hard]) {
    const tool = tools.find(entry => entry.id === id);
    assert.deepEqual([tool.access, tool.approval, tool.destructive, tool.connection], ['write', 'none', soft.includes(id) ? false : undefined, { provider: 'google', scope: FORCE_SSL }], id);
    assert.ok(tool.outputSchema && /유튜브/.test(tool.description), id);
  }
  const read = tools.find(entry => entry.id === 'youtube.list_comment_threads');
  assert.deepEqual([read.access, read.connection.scope], ['read', FORCE_SSL]);
  const { createConnectionResolver } = await import('../src/connections.js');
  const { fakeStore } = await import('./oauth-helpers.js');
  const store = fakeStore();
  await store.upsertConnection({ workspaceId: 'w1', provider: 'google', label: 'work', accountRef: 'w@x', scopes: ['openid', 'email', 'https://www.googleapis.com/auth/youtube.readonly'], tokens: { accessToken: 'a', refreshToken: 'r', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } });
  const resolver = createConnectionResolver({ store, env: {}, workspaceId: 'w1', fetcher: scriptedFetcher(() => jsonResponse({})), log: () => {} });
  assert.deepEqual(await resolver.resolve(tools.find(tool => tool.id === 'youtube.post_comment').connection), { ok: false, status: 409, error: 'connection_scope_missing' });
});
