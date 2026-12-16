// The chat apps: { id, name: { en, ko }, credentials: [{ name, label: { en, ko }, hint: { en, ko } }], validate(secrets), send({ message,
// secrets, fetch }) }. `validate` throws RangeError (the message never repeats a value); `send` answers { ok } or { ok: false, error } with a
// short code, never a provider's body. A message is { workspaceName, toolId, connectionLabel, url } (or { test: true, workspaceName }): never
// the call's input. Web APIs only.
import { checkPublicHttpsUrl } from '@gorihq/core/webhooks';

export const SEND_TIMEOUT_MS = 10000;
const NAME_MAX = 100;

// Workspace names and key labels come from members: one line, bounded.
const clean = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);

// The message text; `esc` is the app's escaping of an untrusted part and `link` how it writes the review link.
function compose(message, esc, link) {
  const workspace = esc(clean(message.workspaceName));
  const lines = message.test
    ? [`Gori test message / 고리 테스트 메시지 (${workspace})`]
    : [
        `A write waits for approval in ${workspace}: ${esc(clean(message.toolId))}${message.connectionLabel ? ` (${esc(clean(message.connectionLabel))})` : ''}`,
        `${workspace} 워크스페이스에서 쓰기 작업이 승인을 기다리고 있습니다.`,
        link(message.url),
      ];
  return lines.join('\n');
}

// https only and the same public-host rule as at save, no redirect followed, a timeout; the answer is the status alone.
async function post(fetcher, url, body) {
  let target;
  try {
    target = checkPublicHttpsUrl(url);
  } catch {
    return { ok: false, error: 'url_not_allowed' };
  }
  try {
    const response = await fetcher(target.href, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Gori-Chat',
      },
      body: JSON.stringify(body),
    });
    try {
      await response.body?.cancel();
    } catch {
      /* nothing to release */
    }
    return response.status >= 200 && response.status <= 299
      ? { ok: true }
      : { ok: false, error: `http_${response.status}` };
  } catch (error) {
    return {
      ok: false,
      error:
        error?.name === 'TimeoutError' || error?.name === 'AbortError'
          ? 'timeout'
          : 'network_error',
    };
  }
}

// Slack takes mrkdwn: & < > are the only characters it treats specially, and escaping < also defuses <!channel> and <@user>.
const slackEscape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const webhookField = {
  name: 'url',
  label: { en: 'Incoming webhook URL', ko: '수신 웹훅 URL' },
};

export const slack = {
  id: 'slack',
  name: { en: 'Slack', ko: '슬랙' },
  credentials: [
    {
      ...webhookField,
      hint: {
        en: 'From a Slack app with Incoming Webhooks turned on: https://hooks.slack.com/services/...',
        ko: '수신 웹훅을 켠 슬랙 앱의 URL: https://hooks.slack.com/services/...',
      },
    },
  ],
  validate: ({ url }) => void checkPublicHttpsUrl(url),
  send: ({ message, secrets, fetch }) =>
    post(fetch, secrets.url, {
      text: compose(
        message,
        slackEscape,
        (url) => `<${slackEscape(url)}|Open in Gori / 고리에서 열기>`,
      ),
    }),
};

// Discord renders Markdown, so a label could otherwise carry a link that hides its address next to the review link.
const discordEscape = (text) => text.replace(/[\\`*_~|[\]()<>]/g, '\\$&');

export const discord = {
  id: 'discord',
  name: { en: 'Discord', ko: '디스코드' },
  credentials: [
    {
      ...webhookField,
      hint: {
        en: 'Channel settings, Integrations, Webhooks: https://discord.com/api/webhooks/...',
        ko: '채널 설정, 연동, 웹후크의 URL: https://discord.com/api/webhooks/...',
      },
    },
  ],
  validate: ({ url }) => void checkPublicHttpsUrl(url),
  send: ({ message, secrets, fetch }) =>
    post(fetch, secrets.url, {
      // No @everyone, role or user mention from a workspace name or label; Discord caps content at 2000 characters.
      allowed_mentions: { parse: [] },
      content: compose(
        message,
        discordEscape,
        (url) => `Open in Gori / 고리에서 열기: ${url}`,
      ).slice(0, 2000),
    }),
};

export const telegram = {
  id: 'telegram',
  name: { en: 'Telegram', ko: '텔레그램' },
  credentials: [
    {
      name: 'botToken',
      label: { en: 'Bot token', ko: '봇 토큰' },
      hint: {
        en: 'From @BotFather, like 123456:ABC-DEF...',
        ko: '@BotFather에서 받은 토큰: 123456:ABC-DEF...',
      },
    },
    {
      name: 'chatId',
      label: { en: 'Chat id', ko: '채팅 ID' },
      hint: {
        en: 'The number of the chat the bot is in, or @channelname',
        ko: '봇이 들어 있는 채팅의 번호, 또는 @채널이름',
      },
    },
  ],
  validate: ({ botToken, chatId }) => {
    if (!/^\d{1,20}:[A-Za-z0-9_-]{1,100}$/.test(botToken))
      throw new RangeError('botToken must look like 123456:ABC-DEF');
    if (!/^(-?\d{1,20}|@[A-Za-z0-9_]{1,64})$/.test(chatId))
      throw new RangeError('chatId must be a number or @channelname');
  },
  // The token is in the request URL, so the URL is never logged. No parse_mode, so the text is plain; 4096 is Telegram's limit.
  send: ({ message, secrets, fetch }) =>
    post(fetch, `https://api.telegram.org/bot${secrets.botToken}/sendMessage`, {
      chat_id: secrets.chatId,
      disable_web_page_preview: true,
      text: compose(
        message,
        (text) => text,
        (url) => `Open in Gori / 고리에서 열기: ${url}`,
      ).slice(0, 4096),
    }),
};
