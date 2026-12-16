// The screen of the @gorihq/chat-notify plugin (core plugins.js `dashboard`): a workspace's chat destinations, where Gori posts when a
// write waits for approval. It lives here, with the dashboard's own files, so every deployment serves it (Node, Docker and the Worker's
// assets) and the plugin's `dashboard.member` lists its URL: it is loaded only when the plugin is listed in gori.config.js.
// Secrets are write-only: cleared as soon as they are submitted and listed masked. Every value is set as text.
import { h } from './dom.js';
import { openConfirm } from './views/dialog.js';
import { emptyState, errorState } from './views/states.js';
import {
  badge,
  isAbortOrAuth,
  localized,
  showFormError,
} from './views/common.js';

const messages = {
  en: {
    'chat.title': 'Chat alerts',
    'chat.lead':
      'Gori posts a message to these chats when a write waits for a member to approve it, with a link to the review page. The message never carries what the call would send.',
    'chat.pick': 'Choose a workspace to set up chat alerts.',
    'chat.none': 'No chat destinations yet.',
    'chat.add': 'Add a destination',
    'chat.app': 'Chat app',
    'chat.label': 'Name',
    'chat.label.hint': 'Shown in this list, for example "#approvals".',
    'chat.save': 'Add',
    'chat.test': 'Send a test',
    'chat.test.ok': 'The test message was sent.',
    'chat.test.failed': 'The chat app did not accept it ({error}).',
    'chat.remove.title': 'Remove this destination?',
    'chat.remove.body':
      'Gori stops posting to it. Its saved secrets are deleted.',
    'chat.missing': 'Fill in every field.',
    'chat.limit': 'Up to {limit} destinations per workspace.',
    'error.destination_limit_reached':
      'This workspace has the most chat destinations it can have.',
    'error.destination_not_found': 'That destination is already gone.',
    'error.destination_unavailable':
      'The saved secrets cannot be read. Remove the destination and add it again.',
  },
  ko: {
    'chat.title': '채팅 알림',
    'chat.lead':
      '쓰기 작업이 멤버의 승인을 기다리면 Gori가 이 채팅에 검토 페이지 링크와 함께 메시지를 보냅니다. 호출이 보낼 내용은 메시지에 담기지 않습니다.',
    'chat.pick': '채팅 알림을 설정할 워크스페이스를 선택하세요.',
    'chat.none': '아직 채팅 대상이 없습니다.',
    'chat.add': '대상 추가',
    'chat.app': '채팅 앱',
    'chat.label': '이름',
    'chat.label.hint': '이 목록에 표시됩니다. 예: "#approvals"',
    'chat.save': '추가',
    'chat.test': '테스트 보내기',
    'chat.test.ok': '테스트 메시지를 보냈습니다.',
    'chat.test.failed': '채팅 앱이 받지 않았습니다 ({error}).',
    'chat.remove.title': '이 대상을 삭제할까요?',
    'chat.remove.body':
      'Gori가 더 이상 보내지 않으며, 저장된 비밀값은 삭제됩니다.',
    'chat.missing': '모든 항목을 입력하세요.',
    'chat.limit': '워크스페이스당 최대 {limit}개까지 추가할 수 있습니다.',
    'error.destination_limit_reached':
      '이 워크스페이스는 더 이상 채팅 대상을 추가할 수 없습니다.',
    'error.destination_not_found': '이미 삭제된 대상입니다.',
    'error.destination_unavailable':
      '저장된 비밀값을 읽을 수 없습니다. 대상을 삭제하고 다시 추가하세요.',
  },
};

let counter = 0;

async function renderWorkspace(ctx, workspaceId) {
  const { t } = ctx.i18n;
  const base = `workspaces/${encodeURIComponent(workspaceId)}/chat`;
  const root = h('section', { 'data-section': 'chat' });
  let data;

  async function reload() {
    try {
      data = await ctx.api.get(base, { signal: ctx.signal });
      paint();
    } catch (failure) {
      if (isAbortOrAuth(failure)) return;
      root.replaceChildren(errorState(ctx, failure, reload));
    }
  }

  function destinationRow(destination) {
    const app = data.apps.find((entry) => entry.id === destination.app);
    const result = h('span', { role: 'status', 'data-test-result': true });
    const test = h(
      'button',
      {
        class: 'ds-btn ds-btn--secondary ds-btn--sm',
        type: 'button',
        'data-action': 'test-chat',
        onClick: async () => {
          test.disabled = true;
          result.replaceChildren();
          try {
            const sent = await ctx.api.post(
              `${base}/destinations/${encodeURIComponent(destination.id)}/test`,
            );
            result.replaceChildren(
              sent.ok
                ? t('chat.test.ok')
                : t('chat.test.failed', { error: sent.error ?? '' }),
            );
          } catch (failure) {
            if (failure?.code !== 'unauthorized')
              showFormError(ctx, result, failure);
          }
          test.disabled = false;
        },
      },
      t('chat.test'),
    );
    const remove = h(
      'button',
      {
        class: 'ds-btn ds-btn--danger-outline ds-btn--sm',
        type: 'button',
        'data-action': 'remove-chat',
        onClick: () =>
          openConfirm(ctx, {
            title: t('chat.remove.title'),
            body: t('chat.remove.body'),
            confirmLabel: t('common.remove'),
            danger: true,
            onConfirm: async () => {
              await ctx.api.delete(
                `${base}/destinations/${encodeURIComponent(destination.id)}`,
              );
              await reload();
            },
          }),
      },
      t('common.remove'),
    );
    return h(
      'li',
      { class: 'ds-list__item', 'data-destination': destination.id },
      h(
        'div',
        { class: 'ds-list__main' },
        h('span', { class: 'ds-list__title' }, destination.label),
        h(
          'span',
          { class: 'ds-list__meta' },
          Object.values(destination.secrets).join(' · '),
        ),
        result,
      ),
      badge(app ? (localized(ctx, app.name) ?? app.id) : destination.app),
      h('div', { class: 'ds-toolbar' }, test, remove),
    );
  }

  function form() {
    const id = `chat-${(counter += 1)}`;
    const app = h(
      'select',
      { class: 'ds-control', id: `${id}-app`, name: 'app' },
      data.apps.map((entry) =>
        h('option', { value: entry.id }, localized(ctx, entry.name)),
      ),
    );
    const label = h('input', {
      class: 'ds-control',
      id: `${id}-label`,
      name: 'label',
      maxlength: '100',
      autocomplete: 'off',
      required: true,
    });
    const secrets = h('div', {});
    let inputs = [];
    const fields = () => {
      const chosen = data.apps.find((entry) => entry.id === app.value);
      inputs = chosen.credentials.map((field) => ({
        name: field.name,
        input: h('input', {
          class: 'ds-control',
          id: `${id}-${field.name}`,
          name: field.name,
          type: 'password',
          autocomplete: 'off',
          spellcheck: 'false',
          required: true,
        }),
        field,
      }));
      secrets.replaceChildren(
        ...inputs.map(({ input, field }) =>
          h(
            'div',
            { class: 'ds-field' },
            h(
              'label',
              { class: 'ds-field__label', for: input.id },
              localized(ctx, field.label),
            ),
            input,
            field.hint
              ? h('p', { class: 'ds-field__hint' }, localized(ctx, field.hint))
              : null,
          ),
        ),
      );
    };
    app.addEventListener('change', fields);
    fields();
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h(
      'button',
      {
        class: 'ds-btn ds-btn--primary ds-btn--md',
        type: 'submit',
        'data-action': 'add-chat',
      },
      t('chat.save'),
    );
    const field = (name, control, hint) =>
      h(
        'div',
        { class: 'ds-field' },
        h('label', { class: 'ds-field__label', for: control.id }, name),
        control,
        hint ? h('p', { class: 'ds-field__hint' }, hint) : null,
      );
    return h(
      'form',
      {
        novalidate: true,
        onSubmit: async (event) => {
          event.preventDefault();
          if (
            !label.value.trim() ||
            inputs.some((f) => !f.input.value.trim())
          ) {
            error.replaceChildren(t('chat.missing'));
            return;
          }
          const body = {
            app: app.value,
            label: label.value.trim(),
            secrets: Object.fromEntries(
              inputs.map((f) => [f.name, f.input.value]),
            ),
          };
          inputs.forEach((f) => {
            f.input.value = '';
          });
          save.disabled = true;
          error.replaceChildren();
          try {
            await ctx.api.post(`${base}/destinations`, body);
          } catch (failure) {
            save.disabled = false;
            if (failure?.code !== 'unauthorized')
              showFormError(ctx, error, failure);
            return;
          }
          await reload();
        },
      },
      field(t('chat.app'), app),
      field(t('chat.label'), label, t('chat.label.hint')),
      secrets,
      error,
      h('div', { class: 'ds-toolbar' }, save),
    );
  }

  function paint() {
    const full = data.destinations.length >= data.limit;
    root.replaceChildren(
      h('p', {}, t('chat.lead')),
      data.destinations.length
        ? h(
            'ul',
            { class: 'ds-list', 'aria-label': t('chat.title') },
            data.destinations.map(destinationRow),
          )
        : h('p', { 'data-empty': true }, t('chat.none')),
      h('h2', {}, t('chat.add')),
      full ? h('p', {}, t('chat.limit', { limit: data.limit })) : form(),
    );
  }

  await reload();
  return root;
}

// #/chat/<workspace id>; #/chat alone opens the member's only workspace, or lists them.
async function renderChat(ctx, route) {
  const { t } = ctx.i18n;
  const [workspaceId] = route.params.segments;
  if (workspaceId) return renderWorkspace(ctx, workspaceId);
  const me = await ctx.api.get('me', { signal: ctx.signal });
  if (me.workspaces.length === 1)
    return renderWorkspace(ctx, me.workspaces[0].id);
  if (!me.workspaces.length)
    return emptyState(ctx, { message: t('member.home.empty.invite_only') });
  return h(
    'div',
    {},
    h('p', {}, t('chat.pick')),
    h(
      'ul',
      { class: 'ds-list' },
      me.workspaces.map((workspace) =>
        h(
          'li',
          { class: 'ds-list__item' },
          h(
            'a',
            { href: `#/chat/${encodeURIComponent(workspace.id)}` },
            workspace.name,
          ),
        ),
      ),
    ),
  );
}

export default {
  nav: [
    {
      route: 'chat',
      icon: 'bell',
      label: { en: messages.en['chat.title'], ko: messages.ko['chat.title'] },
    },
  ],
  views: { chat: renderChat },
  messages,
};
