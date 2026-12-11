import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenCache } from '../src/token-cache.js';

// A store double with the contract's lease semantics, held in memory and shared by every handle (as the database would be).
function fakeStore() {
  const row = { token: null, lease: null, leaseEnds: 0 };
  return {
    row,
    getProviderToken: async () => row.token,
    claimProviderTokenIssue: async (_w, _c, _v, leaseMs) => {
      if (row.token) return { token: row.token };
      if (row.lease && row.leaseEnds > Date.now()) return { wait: true };
      row.lease = crypto.randomUUID();
      row.leaseEnds = Date.now() + leaseMs;
      return { lease: row.lease, leaseEnds: row.leaseEnds };
    },
    saveProviderToken: async (_w, _c, _v, lease, token) => {
      if (row.lease !== lease) return false;
      Object.assign(row, { token, lease: null });
      return true;
    },
    releaseProviderTokenIssue: async (_w, _c, lease) => {
      if (row.lease === lease) row.lease = null;
    },
    dropProviderToken: async () => false,
  };
}
const FAST = {
  leaseMs: 200,
  issueMs: 100,
  totalMs: 600,
  pollMs: 10,
  marginMs: 10,
};
const handle = (store, limits = FAST) => tokenCache(store, 'w', 'c', 0, limits);
const expires = () => Date.now() + 60000;

test('a slow issue is cut off before its lease ends, so a second caller never issues alongside it', async () => {
  const store = fakeStore();
  let aborted = false;
  let issued = 0;
  const slow = handle(store).issue(
    ({ signal }) =>
      new Promise((resolve) => {
        issued += 1;
        signal.addEventListener('abort', () => (aborted = true));
        setTimeout(() => resolve({ token: 'late', expires: expires() }), 400);
      }),
  );
  await assert.rejects(slow, {
    status: 502,
    error: 'provider_unavailable',
  });
  assert.equal(aborted, true);
  assert.equal(issued, 1);
  assert.equal(store.row.token, null, 'a cut-off issue stores nothing');
});

test('an issue whose lease was lost uses the cache, never its own token', async () => {
  const store = fakeStore();
  const first = handle(store).issue(async () => {
    // Another caller took over and stored its token while this one was working.
    store.row.lease = 'someone-else';
    store.row.token = 'theirs';
    store.saveProviderToken = async () => false;
    return { token: 'mine', expires: expires() };
  });
  assert.equal(await first, 'theirs');
  const lost = fakeStore();
  lost.saveProviderToken = async () => false;
  await assert.rejects(
    handle(lost).issue(async () => ({ token: 'mine', expires: expires() })),
    { error: 'provider_unavailable' },
  );
});

test('waiting for an issuer that never finishes ends in provider_unavailable, not a hang', async () => {
  const store = fakeStore();
  store.row.lease = 'stuck';
  store.row.leaseEnds = Date.now() + 60000;
  const started = Date.now();
  await assert.rejects(
    handle(store, { ...FAST, totalMs: 120 }).issue(async () => assert.fail()),
    { status: 502, error: 'provider_unavailable' },
  );
  assert.ok(Date.now() - started < 1000);
});

test('waiters read the token the one issuer stored', async () => {
  const store = fakeStore();
  let issued = 0;
  const issue = async () => {
    issued += 1;
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { token: 't', expires: expires() };
  };
  const tokens = await Promise.all(
    [1, 2, 3].map(() => handle(store).issue(issue)),
  );
  assert.deepEqual(tokens, ['t', 't', 't']);
  assert.equal(issued, 1);
});

test('a waiter that claims just before the deadline does not get a full issue on top of it', async () => {
  const store = fakeStore();
  store.row.lease = 'other';
  store.row.leaseEnds = Date.now() + 90;
  const started = Date.now();
  let aborted = false;
  await assert.rejects(
    handle(store, {
      ...FAST,
      issueMs: 1000,
      totalMs: 120,
      releaseMs: 20,
    }).issue(
      ({ signal }) =>
        new Promise((_resolve) =>
          signal.addEventListener('abort', () => {
            aborted = true;
          }),
        ),
    ),
    { error: 'provider_unavailable' },
  );
  assert.equal(aborted, true);
  assert.ok(Date.now() - started < 200, `took ${Date.now() - started} ms`);
});

test('a storage call that never answers cannot hold the call past its deadline', async () => {
  const store = fakeStore();
  store.claimProviderTokenIssue = () => new Promise(() => {});
  const started = Date.now();
  await assert.rejects(
    handle(store, { ...FAST, totalMs: 80 }).issue(async () => assert.fail()),
    { error: 'provider_unavailable' },
  );
  assert.ok(Date.now() - started < 200);
  // A release that hangs after a failed issue is not waited for either.
  const hung = fakeStore();
  hung.releaseProviderTokenIssue = () => new Promise(() => {});
  const begun = Date.now();
  await assert.rejects(
    handle(hung, { ...FAST, releaseMs: 30 }).issue(async () => {
      throw { status: 502, error: 'provider_error' };
    }),
    { error: 'provider_error' },
  );
  assert.ok(Date.now() - begun < 200);
});

test('a claim that answers after the caller gave up hands its lease back', async () => {
  const store = fakeStore();
  const released = [];
  store.claimProviderTokenIssue = () =>
    new Promise((resolve) =>
      setTimeout(
        () => resolve({ lease: 'late', leaseEnds: Date.now() + 1000 }),
        100,
      ),
    );
  store.releaseProviderTokenIssue = async (_w, _c, lease) => {
    released.push(lease);
  };
  await assert.rejects(
    handle(store, { ...FAST, totalMs: 30 }).issue(async () => assert.fail()),
    { error: 'provider_unavailable' },
  );
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(released, ['late']);
});

test('an issue never runs into the end of its lease', async () => {
  // A delayed claim answer: only 30 ms of the lease is left and the margin is 50, so nothing is issued.
  const late = fakeStore();
  late.claimProviderTokenIssue = async () => ({
    lease: 'l',
    leaseEnds: Date.now() + 30,
  });
  await assert.rejects(
    handle(late, { ...FAST, marginMs: 50 }).issue(async () => assert.fail()),
    { error: 'provider_unavailable' },
  );
  // With 60 ms left and a margin of 40, the issue is cut off after about 20 ms.
  const short = fakeStore();
  short.claimProviderTokenIssue = async () => ({
    lease: 'l',
    leaseEnds: Date.now() + 60,
  });
  const started = Date.now();
  let aborted = false;
  await assert.rejects(
    handle(short, { ...FAST, marginMs: 40, issueMs: 1000 }).issue(
      ({ signal }) =>
        new Promise(() =>
          signal.addEventListener('abort', () => {
            aborted = true;
          }),
        ),
    ),
    { error: 'provider_unavailable' },
  );
  assert.equal(aborted, true);
  assert.ok(Date.now() - started < 55);
});
