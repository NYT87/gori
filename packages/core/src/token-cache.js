// The token cache an own-key integration gets as `tokens` in `run`: one short-lived token per saved key, kept encrypted in the
// store and shared by every process and isolate. The token never leaves this handle except to the integration that asked.
// `version` is the saved key's secrets_version the call resolved; the store refuses tokens, leases and saves of any other version.
// Limits (milliseconds), overridable for tests: an issue is cut off after `issueMs`, which must be shorter than the `leaseMs` that
// keeps others from issuing; the whole call, waiting included, ends after `totalMs`.
const LIMITS = { leaseMs: 30000, issueMs: 20000, totalMs: 45000, pollMs: 150 };
// A plain object, like an integration's own outcomes, so a caller returns it as the tool result.
const unavailable = () => ({
  status: 502,
  error: 'provider_unavailable',
  providerAttempts: 0,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function tokenCache(store, workspaceId, credentialId, version, limits) {
  const { leaseMs, issueMs, totalMs, pollMs } = { ...LIMITS, ...limits };
  // Runs issue({ signal }), aborting the signal and rejecting when it takes longer than `issueMs`.
  async function limited(issue) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(unavailable());
      }, issueMs);
    });
    try {
      return await Promise.race([
        issue({ signal: controller.signal }),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    // The cached token, or null.
    get: () => store.getProviderToken(workspaceId, credentialId, version),
    // Forget `token` because the provider refused it; a newer token already stored is kept.
    drop: (token) =>
      store.dropProviderToken(workspaceId, credentialId, version, token),
    // The cached token, else the one `issue({ signal })` returns as { token, expires } (expires in epoch milliseconds). Only one
    // caller issues at a time: the others wait and read its token. A failed issue throws to its caller and lets the next waiter
    // try. Ends in a provider_unavailable outcome (thrown) instead of waiting past the deadline.
    async issue(issue) {
      const deadline = Date.now() + totalMs;
      while (Date.now() < deadline) {
        const claim = await store.claimProviderTokenIssue(
          workspaceId,
          credentialId,
          version,
          leaseMs,
        );
        if (claim.token) return claim.token;
        // The saved key was deleted or its secrets replaced: nothing current to cache a token under.
        if (claim.gone) return (await limited(issue)).token;
        if (claim.wait) {
          await sleep(pollMs);
          continue;
        }
        try {
          const { token, expires } = await limited(issue);
          const saved = await store.saveProviderToken(
            workspaceId,
            credentialId,
            version,
            claim.lease,
            token,
            expires,
          );
          if (saved) return token;
          // The lease was lost (a slow issue) or the secrets replaced: use what the cache holds, never this call's own token.
          const cached = await store.getProviderToken(
            workspaceId,
            credentialId,
            version,
          );
          if (cached) return cached;
          throw unavailable();
        } catch (error) {
          await store
            .releaseProviderTokenIssue(workspaceId, credentialId, claim.lease)
            .catch(() => {});
          throw error;
        }
      }
      throw unavailable();
    },
  };
}
