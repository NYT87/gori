// The token cache an own-key integration gets as `tokens` in `run`: one short-lived token per saved key, kept encrypted in the
// store and shared by every process and isolate. The token never leaves this handle except to the integration that asked.
const LEASE_MS = 30000; // longer than any issue request (integrations time out at 10 s), so a crashed issuer frees the lease
const POLL_MS = 150;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function tokenCache(store, workspaceId, credentialId) {
  return {
    // The cached token, or null.
    get: () => store.getProviderToken(workspaceId, credentialId),
    // Forget `token` because the provider refused it; a newer token already stored is kept.
    drop: (token) => store.dropProviderToken(workspaceId, credentialId, token),
    // The cached token, else the one `issue()` returns as { token, expires } (expires in epoch milliseconds). Only one caller issues at
    // a time: the others wait and read its token. A failed issue throws to its caller and lets the next waiter try.
    async issue(issue) {
      for (;;) {
        const claim = await store.claimProviderTokenIssue(
          workspaceId,
          credentialId,
          LEASE_MS,
        );
        if (claim.token) return claim.token;
        if (claim.gone) return (await issue()).token; // the saved key was deleted: nothing to cache it under
        if (claim.wait) {
          await sleep(POLL_MS);
          continue;
        }
        try {
          const { token, expires } = await issue();
          await store.saveProviderToken(
            workspaceId,
            credentialId,
            claim.lease,
            token,
            expires,
          );
          return token;
        } catch (error) {
          await store
            .releaseProviderTokenIssue(workspaceId, credentialId, claim.lease)
            .catch(() => {});
          throw error;
        }
      }
    },
  };
}
