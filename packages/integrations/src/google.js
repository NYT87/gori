// Google's OAuth provider, shared by Gmail, YouTube, Google Calendar and Google Drive (each names it as its `oauth`, so core keeps
// one app for all four), and the one request helper their tools use.
const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';
const YOUTUBE_READONLY = 'https://www.googleapis.com/auth/youtube.readonly';

export const google = {
  id: 'google',
  title: 'Google',
  name: { en: 'Google', ko: '구글' },
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  userinfoUrl: 'https://openid.connect.googleapis.com/v1/userinfo',
  allowedScopes: [
    'openid',
    'email',
    GMAIL_READONLY,
    ...['send', 'compose', 'modify', 'labels'].map(
      (name) => `https://www.googleapis.com/auth/gmail.${name}`,
    ),
    YOUTUBE_READONLY,
    'https://www.googleapis.com/auth/youtube.force-ssl',
    ...[
      'calendar.readonly',
      'calendar.events',
      'drive.readonly',
      'drive.file',
    ].map((name) => `https://www.googleapis.com/auth/${name}`),
  ],
  // Without these Google issues no refresh token.
  authParams: { access_type: 'offline', prompt: 'consent' },
  // Google documents no way to force a fresh login: an approval sign-in makes the person pick the account.
  approvalParams: { prompt: 'select_account' },
};

// One request to a Google API with a connection's access token. Returns { body } or { failure }, a finished tool result.
// `json` sends a JSON body, `body` and `type` any other one; `badRequest` maps a 400 to invalid_input (a query or event the provider rejects); `raw` returns the reply's bytes (an ArrayBuffer) instead of parsed JSON,
// read in chunks and cut off (`413 file_too_large`) once it passes `maxBytes`, so a huge reply never sits in memory.
// Provider bodies are never forwarded: a 403 body is read only to tell a quota refusal from any other one.
const QUOTA_REASONS = new Set([
  'quotaExceeded',
  'rateLimitExceeded',
  'dailyLimitExceeded',
  'userRateLimitExceeded',
]);

export async function googleCall(
  url,
  token,
  fetcher,
  {
    notFound = false,
    method = 'GET',
    json,
    body,
    type,
    raw = false,
    maxBytes = Infinity,
    badRequest = false,
    limitError = 'provider_rate_limited',
  } = {},
) {
  if (json !== undefined)
    [body, type] = [JSON.stringify(json), 'application/json'];
  let response;
  try {
    response = await fetcher(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        accept: raw ? '*/*' : 'application/json',
        ...(type === undefined ? {} : { 'content-type': type }),
      },
      ...(body === undefined ? {} : { body }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return {
      failure: {
        status: 502,
        error: 'provider_unavailable',
        providerAttempts: 1,
      },
    };
  }
  if (response.status === 401)
    return {
      failure: {
        status: 409,
        error: 'connection_expired',
        providerAttempts: 1,
      },
    };
  // Calendar answers 410 for an event that is already deleted.
  if (notFound && (response.status === 404 || response.status === 410))
    return { failure: { status: 404, error: 'no_data', providerAttempts: 1 } };
  if (response.status === 403) {
    const reasons = await response.json().then(
      (body) => body?.error?.errors?.map((entry) => entry?.reason) ?? [],
      () => [],
    );
    const limited = reasons.some((reason) => QUOTA_REASONS.has(reason));
    return {
      failure: {
        status: limited ? 429 : 502,
        error: limited ? limitError : 'provider_error',
        providerAttempts: 1,
      },
    };
  }
  if (badRequest && response.status === 400)
    return {
      failure: { status: 400, error: 'invalid_input', providerAttempts: 1 },
    };
  if (response.status === 429)
    return { failure: { status: 429, error: limitError, providerAttempts: 1 } };
  if (!response.ok)
    return {
      failure: { status: 502, error: 'provider_error', providerAttempts: 1 },
    };
  if (response.status === 204) return { body: {} };
  try {
    if (!raw) {
      const body = await response.json();
      // A 200 that is not a JSON object (null, an array) is no answer these tools can read.
      if (body === null || typeof body !== 'object' || Array.isArray(body))
        throw new Error('not an object');
      return { body };
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          failure: {
            status: 413,
            error: 'file_too_large',
            providerAttempts: 1,
          },
        };
      }
      chunks.push(value);
    }
    return { body: await new Blob(chunks).arrayBuffer() };
  } catch {
    return {
      failure: { status: 502, error: 'provider_error', providerAttempts: 1 },
    };
  }
}

// Request helpers Google Calendar and Google Drive share.
export const PAGE = /^[A-Za-z0-9_.~+/=-]{1,2048}$/;
export const optional = (value, pattern) =>
  value === undefined || (typeof value === 'string' && pattern.test(value));
export const pick = (object) =>
  Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined));
export const ok = (data) => ({ status: 200, providerAttempts: 1, data });
