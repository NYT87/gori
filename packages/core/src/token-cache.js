// The token cache an own-key integration gets as `tokens` in `run`: one short-lived token per saved key, kept encrypted in the
// store and shared by every process and isolate. The token never leaves this handle except to the integration that asked.
// `version` is the saved key's secrets_version the call resolved; the store refuses tokens, leases and saves of any other version.
// Limits (milliseconds), overridable for tests: an issue is cut off after `issueMs`, which must be shorter than the `leaseMs` that
// keeps others from issuing; the whole call (waiting, issuing and every storage call) ends after `totalMs`; cleanup after a failure
// waits at most `releaseMs`.
const LIMITS = {
  leaseMs: 30000,
  issueMs: 20000,
  totalMs: 45000,
  pollMs: 150,
  releaseMs: 1000,
};
// A plain object, like an integration's own outcomes, so a caller returns it as the tool result.
const unavailable = () => ({
  status: 502,
  error: 'provider_unavailable',
  providerAttempts: 0,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `promise`, or a provider_unavailable rejection once `ms` have passed (the work itself is not cancelled).
async function within(promise, ms, onTimeout) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => {
        onTimeout?.();
        reject(unavailable());
      },
      Math.max(0, ms),
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function tokenCache(store, workspaceId, credentialId, version, limits) {
  const { leaseMs, issueMs, totalMs, pollMs, releaseMs } = {
    ...LIMITS,
    ...limits,
  };
  return {
    // The cached token, or null.
    get: () => store.getProviderToken(workspaceId, credentialId, version),
    // Forget `token` because the provider refused it; a newer token already stored is kept.
    drop: (token) =>
      store.dropProviderToken(workspaceId, credentialId, version, token),
    // The cached token, else the one `issue({ signal })` returns as { token, expires } (expires in epoch milliseconds). Only one
    // caller issues at a time: the others wait and read its token. A failed issue throws to its caller and lets the next waiter
    // try. Ends in a thrown provider_unavailable outcome, never later than `totalMs`, when it cannot get a token: the wait or the
    // issue ran out of time, or the saved key was deleted or its secrets replaced (nothing current to hold a lease on).
    async issue(issue) {
      const deadline = Date.now() + totalMs;
      const left = () => deadline - Date.now();
      while (left() > 0) {
        const claim = await within(
          store.claimProviderTokenIssue(
            workspaceId,
            credentialId,
            version,
            leaseMs,
          ),
          left(),
        );
        if (claim.token) return claim.token;
        if (claim.gone) throw unavailable();
        if (claim.wait) {
          await sleep(Math.min(pollMs, Math.max(0, left())));
          continue;
        }
        try {
          const controller = new AbortController();
          const { token, expires } = await within(
            issue({ signal: controller.signal }),
            Math.min(issueMs, left()),
            () => controller.abort(),
          );
          const saved = await within(
            store.saveProviderToken(
              workspaceId,
              credentialId,
              version,
              claim.lease,
              token,
              expires,
            ),
            left(),
          );
          if (saved) return token;
          // The lease was lost (a slow issue) or the secrets replaced: use what the cache holds, never this call's own token.
          const cached = await within(
            store.getProviderToken(workspaceId, credentialId, version),
            left(),
          );
          if (cached) return cached;
          throw unavailable();
        } catch (error) {
          await within(
            store.releaseProviderTokenIssue(
              workspaceId,
              credentialId,
              claim.lease,
            ),
            releaseMs,
          ).catch(() => {});
          throw error;
        }
      }
      throw unavailable();
    },
  };
}
