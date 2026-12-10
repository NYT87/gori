// Polling triggers (#13): the background task that polls due trigger instances. Web APIs only.
// An instance is bound to a workspace, the end user it serves and one saved key or OAuth connection. Its first poll takes a
// baseline and sends nothing; later polls send each new item as a `trigger.fired` webhook event, with ids only. When the key or
// connection is gone or expired, the instance is disabled with a reason and a `trigger.disabled` event is sent.
// The only state kept is the trigger's cursor; no provider response body is stored, logged or sent.
import { triggerOf } from './catalog.js';
import { createConnectionResolver } from './connections.js';
import { allowedIntegrations } from './plugins.js';
import { emitWebhook } from './webhooks.js';

// Provider requests one background run may spend on triggers: the Workers free plan allows 50 per run, and webhook delivery uses up to 20.
export const TRIGGER_BUDGET = 25;
// Bounds of an instance's poll interval, in minutes (checked when an instance is created).
export const MIN_INTERVAL_MINUTES = 5;
export const MAX_INTERVAL_MINUTES = 1440;
// A claim outlives one run's polls (25 requests, each with its own timeout) with room to spare.
const CLAIM_MS = 5 * 60 * 1000;
const MINUTE_MS = 60000;

// The instance's secrets ({ secrets } or { token }), or { gone: reason } when its key or connection no longer works, or { error } for a
// failure worth retrying.
async function credentialsOf(store, instance, trigger, { fetcher, log }) {
  const workspaceId = instance.workspace_id;
  if (instance.connection_id !== null) {
    const found = await createConnectionResolver({
      store,
      workspaceId,
      userId: instance.user_id,
      fetcher,
      log,
    }).resolve({
      provider: trigger.provider,
      integration: trigger.integration,
      name: instance.connection_id,
    });
    if (found.ok) return { token: found.accessToken };
    return found.status < 500 ? { gone: found.error } : { error: found.error };
  }
  const platform = instance.credential_id === 'platform';
  const secrets = platform
    ? await store.getPlatformCredentials(trigger.integration)
    : await store.getProviderCredentials(workspaceId, instance.credential_id);
  if (secrets) return { secrets };
  return {
    gone: platform ? 'provider_not_configured' : 'connection_not_found',
  };
}

const eventData = (instance) => ({
  trigger_instance_id: instance.id,
  trigger_id: instance.trigger_id,
  user_id: instance.user_id,
});

// Disables the instance and sends trigger.disabled, once: the store's compare-and-set reports only the call that changed it.
async function disable(store, instance, reason, log) {
  if (
    await store.setTriggerInstanceStatus(
      instance.workspace_id,
      instance.id,
      'disabled',
      reason,
    )
  )
    await emitWebhook(
      store,
      instance.workspace_id,
      'trigger.disabled',
      { ...eventData(instance), status: 'disabled', status_reason: reason },
      log,
    );
}

// Polls the due instances, oldest due first, within `budget` provider requests. Returns counts for the background report.
export async function runTriggers({
  store,
  fetch: fetcher = fetch,
  now = Date.now(),
  log = console.error,
  budget = TRIGGER_BUDGET,
}) {
  const report = { polled: 0, fired: 0, disabled: 0, deferred: 0, failed: 0 };
  const claimed = await store.claimDueTriggerInstances({
    nowIso: new Date(now).toISOString(),
    untilIso: new Date(now + CLAIM_MS).toISOString(),
    limit: budget,
  });
  let spent = 0;
  for (const instance of claimed) {
    const trigger = triggerOf(instance.trigger_id);
    const allowed =
      trigger &&
      (await allowedIntegrations(store, instance.workspace_id)).includes(
        trigger.integration,
      );
    if (!allowed) {
      await disable(store, instance, 'trigger_unavailable', log);
      report.disabled += 1;
      continue;
    }
    // Checked again at each poll: the stored config was valid for the trigger as it was when the instance was made.
    const config = trigger.parse(instance.config);
    if (!config) {
      await disable(store, instance, 'config_invalid', log);
      report.disabled += 1;
      continue;
    }
    const cost = trigger.cost(config);
    if (spent + cost > budget) {
      // shortcut: the claim is left to lapse, so a deferred instance waits up to CLAIM_MS; release it explicitly if that delay matters.
      report.deferred += 1;
      continue;
    }
    spent += cost;
    const nextPollAt = new Date(
      now + instance.interval_minutes * MINUTE_MS,
    ).toISOString();
    const auth = await credentialsOf(store, instance, trigger, {
      fetcher,
      log,
    });
    if (auth.gone) {
      await disable(store, instance, auth.gone, log);
      report.disabled += 1;
      continue;
    }
    let result = auth.error ? { error: auth.error } : null;
    if (!result) {
      try {
        result = await trigger.poll({
          config,
          cursor: instance.cursor,
          ...auth,
          fetch: fetcher,
          now,
        });
      } catch (error) {
        log(
          `trigger_poll_failed trigger=${instance.trigger_id} error=${error?.name ?? 'Error'}`,
        );
        result = { error: 'trigger_failed' };
      }
    }
    report.polled += 1;
    if (result.error) {
      report.failed += 1;
      await store.recordTriggerPoll(instance.id, {
        errorCode: result.error,
        nextPollAt,
      });
      continue;
    }
    // The first poll is the baseline: it sends no backlog. Events are sent before the cursor moves, so a crash in between repeats
    // them on the next poll rather than losing them (at least once; each event carries the provider's own id to dedupe on).
    if (instance.cursor !== null)
      for (const event of result.events ?? []) {
        await emitWebhook(
          store,
          instance.workspace_id,
          'trigger.fired',
          { ...eventData(instance), event },
          log,
        );
        report.fired += 1;
      }
    await store.recordTriggerPoll(instance.id, {
      cursor: result.cursor ?? instance.cursor,
      nextPollAt,
    });
  }
  return report;
}
