import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../src/build.js';
import {
  CLOUD_URL,
  PUBLIC_DOCS,
  REPO,
  homePage,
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

test('layout: header links Home, Documentation, Integrations, Gori Cloud and marks the current page', () => {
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
  assert.deepEqual(links.slice(0, 4), [
    'index.html',
    'docs.html',
    'integrations/index.html',
    CLOUD_URL,
  ]);
  assert.match(html, /href="integrations\/index.html" aria-current="page"/);
  assert.match(html, /<title>t · Gori<\/title>/);
});

test('homePage: banner hero, self-hosted copy, and a link to Gori Cloud', () => {
  const { body } = homePage();
  assert.match(body, /<img[^>]+src="assets\/banner.png"[^>]+alt="Gori 고리/);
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

async function htmlFiles(dir) {
  return (await readdir(dir)).filter((f) => f.endsWith('.html'));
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
      'docs.html',
      'index.html',
    ].sort(),
  );
  await readFile(join(out, 'assets/banner.png'));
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
    ids[page] = new Set(
      [...html[page].matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]),
    );
  }
  const broken = [];
  for (const page of pages.filter((p) => p !== '404.html')) {
    for (const [, href] of html[page].matchAll(/<a\b[^>]*?href="([^"]*)"/g)) {
      if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
      const [path, hash] = href.split('#');
      const target = path === '' ? page : path;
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
