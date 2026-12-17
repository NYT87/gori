import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../src/build.js';
import { mergeCommunity } from '../src/refresh-community.js';
import integrations from '@gorihq/integrations';
import coupang from '@gorihq/integration-coupang';
import naverCommerce from '@gorihq/integration-naver-commerce';
import {
  CLOUD_URL,
  KIND_LABELS,
  PUBLIC_DOCS,
  REPO,
  communityPage,
  homePage,
  integrationPage,
  integrationsPage,
  layout,
  overviewPage,
  renderDoc,
  rewriteDocLink,
} from '../src/render.js';

const FILES = PUBLIC_DOCS.map((d) => d.file);

test('rewriteDocLink: doc to doc becomes a sibling html page', () => {
  assert.equal(rewriteDocLink('api.md', 'agents.md'), 'api.html');
  assert.equal(
    rewriteDocLink('./api.md#webhooks', 'agents.md'),
    'api.html#webhooks',
  );
});

test('rewriteDocLink: unpublished and repository paths point at GitHub', () => {
  assert.equal(
    rewriteDocLink('brand-guidelines.md', 'api.md'),
    `${REPO}/blob/main/docs/brand-guidelines.md`,
  );
  assert.equal(
    rewriteDocLink('../packages/core/src/catalog.js', 'api.md'),
    `${REPO}/blob/main/packages/core/src/catalog.js`,
  );
});

test('rewriteDocLink: absolute and anchor links are unchanged', () => {
  for (const href of [
    'https://example.com/x',
    'mailto:a@b.c',
    '#mcp',
    '//cdn/x',
  ])
    assert.equal(rewriteDocLink(href, 'api.md'), href);
});

test('renderDoc: title from the first h1, outline from h2, heading ids', () => {
  const md =
    '# My title\n\nIntro.\n\n## First part\n\n### Detail\n\n## Second `part`\n\n## First part\n';
  const { title, html, outline } = renderDoc(md, 'x.md');
  assert.equal(title, 'My title');
  assert.deepEqual(
    outline.map((o) => o.id),
    ['first-part', 'second-part', 'first-part-1'],
  );
  assert.match(html, /<h3 id="detail">/);
  assert.doesNotMatch(html, /id="my-title"/);
});

test('renderDoc: heading ids stay unique when a suffixed slug already exists', () => {
  const { html } = renderDoc('# T\n\n## Foo\n\n## Foo\n\n## Foo-1\n', 'x.md');
  const ids = [...html.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(ids, ['foo', 'foo-1', 'foo-1-1']);
});

test('rewriteDocLink: root-relative links stay as written', () => {
  assert.equal(rewriteDocLink('/gori/api.html', 'api.md'), '/gori/api.html');
  assert.equal(rewriteDocLink('/', 'api.md'), '/');
});

test('layout: the theme icon is chosen by CSS, not by the deferred script', async () => {
  const css = await readFile(
    new URL('../src/site.css', import.meta.url),
    'utf8',
  );
  assert.match(
    css,
    /html\[data-theme='light'\] svg\[data-theme-icon='light'\]/,
  );
  assert.match(
    css,
    /html:not\(\[data-theme\]\) svg\[data-theme-icon='light'\]/,
  );
  const html = layout({
    title: 't',
    description: 'd',
    root: '',
    page: 'docs',
    body: '',
    path: '',
  });
  assert.doesNotMatch(html, /data-theme-icon="[a-z]+" hidden/);
});

test('renderDoc: tables scroll inside their own container', () => {
  const { html } = renderDoc(
    '# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n',
    'x.md',
  );
  assert.match(html, /<div class="ds-table-wrap"><table class="ds-table/);
});

test('layout: header links Home, Documentation, Integrations, Community, Gori Cloud and marks the current page', () => {
  const html = layout({
    title: 't',
    description: 'd',
    root: '',
    page: 'integrations',
    body: '',
    path: '',
  });
  const links = [
    ...html.matchAll(/class="ds-header__link" href="([^"]+)"/g),
  ].map((m) => m[1]);
  assert.deepEqual(links.slice(0, 5), [
    'index.html',
    'docs.html',
    'integrations/index.html',
    'community.html',
    CLOUD_URL,
  ]);
  assert.match(html, /href="integrations\/index.html" aria-current="page"/);
  assert.match(html, /<title>t · Gori<\/title>/);
});

test('homePage: banner hero, self-hosted copy, and a link to Gori Cloud', () => {
  const { body } = homePage();
  // The banner is HTML in the theme's colours, so it follows light and dark.
  assert.match(body, /class="brand-banner"/);
  assert.match(
    body,
    /<h1 class="banner-title">Korean services\.<br>Connected to your agents\.<\/h1>/,
  );
  assert.match(body, /stroke="var\(--accent\)"/);
  assert.doesNotMatch(body, /<img/);
  assert.match(body, /self-hosted/i);
  assert.match(body, /href="deployment.html"/);
  assert.match(body, /href="integrations\/index.html"/);
  assert.ok(body.includes(`href="${CLOUD_URL}"`));
});

test('overviewPage: doc layout with Overview current and a card per doc', () => {
  const docs = PUBLIC_DOCS.map((d) => ({ ...d, title: d.file }));
  const { body } = overviewPage(docs);
  assert.match(body, /class="docs-side ds-nav"/);
  assert.match(body, /href="docs.html" aria-current="page">Overview/);
  assert.equal(
    (body.match(/class="doc-card ds-card"/g) ?? []).length,
    PUBLIC_DOCS.length,
  );
});

const SAMPLE = [
  {
    id: 'acme',
    kind: 'oauth',
    name: { en: 'Acme <b>', ko: '애크미' },
    description: { en: 'Does "things" & more' },
    tools: [
      { id: 'acme.read_x', title: 'Read X', access: 'read' },
      { id: 'acme.send_y', title: 'Send Y', access: 'write' },
    ],
  },
  {
    id: 'kakao_search',
    kind: 'platform_key',
    name: { en: 'Kakao Search', ko: '카카오 검색' },
    description: { en: 'Places', ko: '로컬 장소 검색' },
    tools: [
      {
        id: 'kakao_search.search_places',
        title: 'Search places',
        access: 'read',
      },
    ],
  },
];

test('integrationsPage: a card per integration with kind, access and search data', () => {
  const { body } = integrationsPage(SAMPLE);
  const cards = [
    ...body.matchAll(/<article class="integration[^"]*"([^>]*)>/g),
  ].map((m) => m[1]);
  assert.equal(cards.length, 2);
  assert.match(cards[0], /data-kind="oauth"/);
  assert.match(cards[0], /data-access="read write"/);
  assert.match(
    cards[1],
    /data-search="[^"]*카카오 검색[^"]*kakao_search.search_places/,
  );
  assert.match(body, /OAuth sign-in/);
  assert.match(body, /<code>acme.send_y<\/code>/);
});

test('KIND_LABELS: every sign-in kind a built-in integration uses has a label', () => {
  const missing = [...new Set(integrations.map((i) => i.kind))].filter(
    (kind) => !KIND_LABELS[kind],
  );
  assert.deepEqual(missing, []);
});

test('integrationsPage: search covers the Korean description', () => {
  const { body } = integrationsPage(SAMPLE);
  assert.match(body, /data-search="[^"]*로컬 장소 검색/);
});

test('integrationsPage: filters hide without JavaScript and results are announced', async () => {
  const css = await readFile(
    new URL('../src/site.css', import.meta.url),
    'utf8',
  );
  // .filters sets display, which beats the browser's own [hidden] rule.
  assert.match(css, /\.filters\[hidden\][^{]*\{\s*display:\s*none/);
  const { body } = integrationsPage(SAMPLE);
  // A live region must stay rendered, or screen readers miss its changes.
  assert.match(body, /id="filter-count"[^>]*aria-live="polite"/);
  assert.doesNotMatch(
    body,
    /aria-live="polite"[^>]*hidden|hidden[^>]*aria-live/,
  );
});

test('integrationsPage: escapes names and descriptions', () => {
  const { body } = integrationsPage(SAMPLE);
  assert.match(body, /Acme &lt;b&gt;/);
  assert.match(body, /Does &quot;things&quot; &amp; more/);
  assert.doesNotMatch(body, /<b>/);
});

test('integrationsPage: filters start hidden, cards visible, empty message is live', () => {
  const { body } = integrationsPage(SAMPLE);
  assert.match(body, /id="integration-filters"[^>]*hidden/);
  assert.doesNotMatch(body, /<article class="integration[^>]*hidden/);
});

// The built-ins plus the Naver Commerce and Coupang packages, which the site lists with a "separate package" badge.
const listed = [...integrations, naverCommerce, coupang];

test('build: the integrations page lists every built-in integration, Naver Commerce and Coupang', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'gori-docs-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await build(out);
  const html = await readFile(join(out, 'integrations/index.html'), 'utf8');
  assert.equal(
    (html.match(/<article class="integration ds-card"/g) ?? []).length,
    listed.length,
  );
  assert.match(html, /Separate package, Node only/);
  assert.match(html, /href="\.\.\/assets\/site\.css"/);
});

// Pages at the root and one folder down, as paths relative to the site root.
async function htmlFiles(dir) {
  const pages = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html')) pages.push(entry.name);
    else if (entry.isDirectory() && entry.name !== 'assets')
      for (const f of await readdir(join(dir, entry.name)))
        if (f.endsWith('.html')) pages.push(`${entry.name}/${f}`);
  }
  return pages;
}

test('build: publishes exactly the allow-list, with no third-party requests', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'gori-docs-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await build(out);

  const pages = await htmlFiles(out);
  assert.deepEqual(
    pages.sort(),
    [
      ...FILES.map((f) => f.replace('.md', '.html')),
      '404.html',
      'community.html',
      'docs.html',
      'index.html',
      'integrations/index.html',
      ...listed.map((i) => `integrations/${i.id}.html`),
    ].sort(),
  );
  assert.ok(!pages.includes('brand-guidelines.html'));

  for (const page of pages) {
    const html = await readFile(join(out, page), 'utf8');
    assert.doesNotMatch(html, /\{\{|\}\}/, `${page}: unreplaced placeholder`);
    // Scripts, stylesheets and images must come from this site, never another host.
    for (const [tag] of html.matchAll(
      /<(?:script|img|link|source|iframe)\b[^>]*>/g,
    )) {
      if (/rel="canonical"/.test(tag)) continue; // metadata, not a request
      assert.doesNotMatch(
        tag,
        /\b(?:src|href)="(?:https?:)?\/\/(?!\/)/,
        `${page}: ${tag}`,
      );
    }
    assert.doesNotMatch(html, /<form\b/);
  }
  // Every shipped stylesheet and script, including the copied tokens, UI and theme files.
  for (const f of (await readdir(join(out, 'assets'))).filter((f) =>
    /\.(css|js)$/.test(f),
  )) {
    const src = await readFile(join(out, 'assets', f), 'utf8');
    if (f.endsWith('.css')) {
      assert.doesNotMatch(src, /url\(\s*['"]?(?:https?:)?\/\//, f);
      assert.doesNotMatch(src, /@import/, f);
    } else {
      assert.doesNotMatch(src, /https?:\/\//, `${f}: remote host`);
      assert.doesNotMatch(src, /\b(?:fetch|XMLHttpRequest|WebSocket)\b/, f);
    }
  }
  assert.ok(
    (await readdir(join(out, 'assets/fonts'))).every((f) =>
      f.endsWith('.woff2'),
    ),
  );
  assert.ok((await readdir(join(out, 'assets/licenses'))).length >= 5);
});

test('build: every relative link and anchor between published docs resolves', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'gori-docs-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await build(out);

  const pages = await htmlFiles(out);
  const ids = {};
  const html = {};
  for (const page of pages) {
    html[page] = await readFile(join(out, page), 'utf8');
    const all = [...html[page].matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    ids[page] = new Set(all);
    assert.equal(ids[page].size, all.length, `${page}: duplicate id`);
  }
  const broken = [];
  for (const page of pages.filter((p) => p !== '404.html')) {
    for (const [, href] of html[page].matchAll(/<a\b[^>]*?href="([^"]*)"/g)) {
      if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
      const [path, hash] = href.split('#');
      const target =
        path === ''
          ? page
          : new URL(path, `https://site/${page}`).pathname.slice(1);
      if (!ids[target]) broken.push(`${page}: ${href} (no such page)`);
      else if (hash && !ids[target].has(hash))
        broken.push(`${page}: ${href} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
});

test('build: the 404 page uses absolute /gori/ links', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'gori-docs-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await build(out);
  const html = await readFile(join(out, '404.html'), 'utf8');
  assert.match(html, /href="\/gori\/assets\/site\.css"/);
  assert.match(html, /href="\/gori\/"/);
});

test('rewriteDocLink: an integration setup guide is published as its page', () => {
  assert.equal(
    rewriteDocLink('integrations/kakao.md#running-it', 'configuration.md'),
    'integrations/kakao.html#running-it',
  );
  assert.equal(
    rewriteDocLink('../operations.md#triggers', 'integrations/dart.md'),
    'operations.html#triggers',
  );
});

const ACME = {
  id: 'acme',
  kind: 'own_key_only',
  name: { en: 'Acme <b>', ko: '애크미' },
  description: { en: 'Reads things.' },
  credentials: [
    'token',
    {
      name: 'apiKey',
      label: { en: 'API key' },
      hint: { en: 'From the console.' },
    },
  ],
  tools: [
    {
      id: 'acme.read_x',
      title: 'Read X',
      summary: 'Reads one X.',
      description: '엑스 조회',
      access: 'read',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The <id>.' },
          kind: { enum: ['a', 'b'] },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['id'],
      },
    },
    {
      id: 'acme.send_y',
      title: 'Send Y',
      summary: 'Sends Y.',
      access: 'write',
      approval: 'required',
      destructive: true,
      scope: ['send', 'read'],
      input: { type: 'object', properties: {} },
    },
  ],
};

test('integrationPage: every tool with its badges, inputs and MCP name', () => {
  const { title, body } = integrationPage(ACME);
  assert.equal(title, 'Acme <b>');
  assert.match(body, /<h1>Acme &lt;b&gt; <span class="ko" lang="ko">애크미/);
  assert.match(body, /<section class="tool" id="acme.read_x">/);
  assert.match(body, /<code>acme_read_x<\/code>/);
  assert.match(
    body,
    /<td><code>id<\/code><\/td><td>string<\/td><td>Yes<\/td><td>The &lt;id&gt;.<\/td>/,
  );
  assert.match(body, /<td>&quot;a&quot; \| &quot;b&quot;<\/td>/);
  assert.match(body, /<td>array of string<\/td>/);
  assert.match(body, /approval required/);
  assert.match(body, /destructive/);
  assert.match(body, /Needs <code>send<\/code>, <code>read<\/code>/);
  assert.match(body, /No inputs\./);
  assert.match(body, /href="#acme.send_y"/);
});

test('integrationPage: key fields from the code, then the guide one level down', () => {
  const guide =
    '# Setting up Acme\n\nGet a key at [the docs](../api.md#errors).\n\n## Running it\n\nFine.\n';
  const { body } = integrationPage(ACME, guide, [
    ACME,
    { id: 'other', name: { en: 'Other' } },
  ]);
  assert.match(body, /<li><code>token<\/code><\/li>/);
  assert.match(
    body,
    /<code>apiKey<\/code> — API key<br><span class="hint">From the console\./,
  );
  assert.doesNotMatch(body, /Setting up Acme/);
  assert.match(body, /<h3 id="running-it">/);
  assert.match(body, /href="\.\.\/api\.html#errors"/);
  assert.match(body, /href="acme.html" aria-current="page"/);
  assert.match(body, /href="other.html"/);
  assert.match(body, /docs\/integrations\/acme\.md/);
});

test('integrationPage: headings inside code fences are left alone', () => {
  const guide = '# Acme\n\n## Setup\n\n```bash\n# comment\n## build\n```\n';
  const { body } = integrationPage(ACME, guide);
  assert.match(body, /<h3 id="setup-1">/);
  assert.match(body, /<code[^>]*>[^]*## build\n<\/code>/);
  assert.doesNotMatch(body, /### build/);
});

test('integrationsPage: each card links to its page', () => {
  const { body } = integrationsPage(SAMPLE);
  assert.match(body, /<h2><a href="kakao_search.html">Kakao Search<\/a><\/h2>/);
});

test('every built-in integration has a setup guide', async () => {
  const guides = await readdir(
    new URL('../../../docs/integrations/', import.meta.url),
  );
  assert.deepEqual(
    integrations.map((i) => `${i.id}.md`).filter((f) => !guides.includes(f)),
    [],
  );
});

test('integrationPage: a guide heading never takes the page ids', () => {
  const guide = '# G\n\n## Tools\n\n## Setup\n\n## acme.read_x\n';
  const { body } = integrationPage(ACME, guide);
  const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(body, /<h3 id="tools-1">/);
});

const pkg = (name, extra = {}) => ({
  name,
  description: { en: `${name} en`, ko: `${name} ko` },
  verified: false,
  ...extra,
});

test('communityPage: verified first, then @gorihq scope, then name', () => {
  const { body } = communityPage([
    pkg('zeta'),
    pkg('alpha'),
    pkg('@gorihq/other'),
    pkg('b-verified', { verified: '2.0.0' }),
    pkg('@gorihq/integrations', { verified: '1.2.0' }),
  ]);
  const names = [...body.matchAll(/package\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, [
    '@gorihq/integrations',
    'b-verified',
    '@gorihq/other',
    'alpha',
    'zeta',
  ]);
  assert.equal(body.match(/ds-badge--accent">Verified/g).length, 2);
  assert.match(body, /Verified 2\.0\.0 /);
  assert.match(communityPage([]).body, /No packages yet/);
  assert.match(body, /<span class="ko" lang="ko">alpha ko<\/span>/);
});

test('communityPage: escapes input, drops non-https repositories, has no install button', () => {
  const { body } = communityPage([
    pkg('<img src=x>', {
      description: { en: '<script>alert(1)</script>', ko: '"><b>' },
      repository: 'javascript:alert(1)',
    }),
    pkg('ok', { repository: 'https://example.com/r"x' }),
  ]);
  assert.doesNotMatch(body, /<img src=x>|<script>|<b>|javascript:/);
  assert.match(body, /&lt;script&gt;/);
  assert.match(body, /href="https:\/\/example.com\/r&quot;x"/);
  assert.doesNotMatch(body, /install<\/(button|a)>|<button/i);
});

const found = (name, description = 'd', repository) => ({
  package: { name, description, links: repository ? { repository } : {} },
});

test('mergeCommunity: keeps verified and ko, refreshes en, adds new as unverified, drops removed', () => {
  const current = [
    pkg('keep', { verified: '1.0.0', repository: 'https://old.example/r' }),
    pkg('gone', { verified: '1.0.0' }),
  ];
  const merged = mergeCommunity(
    {
      objects: [
        found('keep', 'new en', 'https://github.com/a/keep'),
        found('fresh', 'fresh en', 'http://insecure.example'),
      ],
    },
    current,
  );
  assert.deepEqual(merged, [
    {
      name: 'fresh',
      description: { en: 'fresh en', ko: '' },
      verified: false,
    },
    {
      name: 'keep',
      description: { en: 'new en', ko: 'keep ko' },
      verified: '1.0.0',
      repository: 'https://github.com/a/keep',
    },
  ]);
});

test('mergeCommunity: rejects a malformed registry response', () => {
  assert.throws(() => mergeCommunity({}, []), /objects/);
  assert.throws(() => mergeCommunity({ objects: [{}] }, []), /name/);
  assert.throws(
    () => mergeCommunity({ total: 2, objects: [found('a')] }, []),
    /1 of 2/,
  );
});
