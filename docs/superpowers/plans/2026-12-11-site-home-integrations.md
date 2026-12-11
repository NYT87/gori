# Docs site: home page, docs overview and integrations list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The docs site opens on a basic self-hosted product page, keeps the docs overview in the doc layout at `docs.html`, and adds a filterable `integrations/index.html` built from `@gorihq/integrations`.

**Architecture:** Pure page renderers in `apps/docs-site/src/render.js` (tested without the filesystem), file work in `build.js`, filtering in `client.js`. Integration data is imported from the workspace package at build time; nothing is fetched at build or page load.

**Tech Stack:** Node 24, ES modules, `marked`, `@nyt87/ui` classes, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-site-home-integrations-design.md`

## Global Constraints

- The site loads nothing from other hosts, and the build makes no network calls.
- Reuse `@nyt87/ui` classes and `site.css`; no new third-party dependencies. `@gorihq/integrations` is added as a workspace devDependency of `@gorihq/docs-site` (`"@gorihq/integrations": "^1.2.0"`, same range as `apps/server`), lockfile updated with `npm install` from the root.
- Doc URLs (`agents.html` and the rest of `PUBLIC_DOCS`) don't change. `index.html` becomes the home page; the overview moves to `docs.html`.
- `integrations.html` is already taken by the published guide `docs/integrations.md`, and stays. The list page is `integrations/index.html` (rendered with `root: '../'`), linked as `integrations/index.html` from root pages, the way the site already links `index.html` explicitly.
- Header nav, in order: Home (`index.html`), Documentation (`docs.html`), Integrations (`integrations/index.html`), Gori Cloud (`CLOUD_URL`). The current one has `aria-current="page"`.
- Page titles end in ` · Gori`; the brand name reads `Gori`.
- Prettier formatting; `npm test`, `npm run check`, `npm run lint`, `npm run format:check` pass from the root.

## Review Focus

- Integration names, descriptions and tool titles containing `<`, `&` or quotes must be escaped in the HTML (Task 2 test).
- Searching Korean text (`카카오`) and tool IDs (`dart.get_company`) must match (Task 2 test on `data-search`; filter logic in `client.js`).
- With JavaScript off, every integration card is visible and the filter controls are hidden, not dead (Task 2 test: filters carry `hidden`, cards don't).
- A filter combination with no match shows a "No integrations match" message announced to screen readers (Task 2 test: an `aria-live` element exists).
- On a phone, `docs.html` uses the same horizontal sidebar as other doc pages (Task 1: it renders through the same sidebar markup as `docPage`).

---

### Task 1: Home page, docs overview page and new header

**Files:**
- Modify: `apps/docs-site/src/render.js` (`layout`, `docPage`; add `homePage`, `overviewPage`, `docsSidebar`)
- Modify: `apps/docs-site/src/build.js` (write `index.html`, `docs.html`; copy the banner)
- Modify: `apps/docs-site/src/site.css` (home hero)
- Test: `apps/docs-site/test/site.test.js`

**Interfaces:**
- Produces: `layout({ title, description, root, page, body, path })` where `page` is `'home' | 'docs' | 'integrations' | '404'` and drives `aria-current` in the nav.
- Produces: `docsSidebar(docs, currentFile)` → HTML string of the `.docs-side` nav; `currentFile` is `'overview'` for the overview. Used by `docPage` and `overviewPage`.
- Produces: `homePage()` → `{ title: 'Gori', body }`; `overviewPage(docs)` → `{ title: 'Documentation', body }`. `docs` is the array `build.js` already makes: `{ file, summary, title }`.

- [ ] **Step 1: Write the failing tests**

```js
test('layout: header links Home, Documentation, Integrations, Gori Cloud and marks the current page', () => {
  const html = layout({ title: 't', description: 'd', root: '', page: 'integrations', body: '', path: '' });
  const links = [...html.matchAll(/class="ds-header__link" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links.slice(0, 4), ['index.html', 'docs.html', 'integrations/index.html', CLOUD_URL]);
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
  assert.equal((body.match(/class="doc-card/g) ?? []).length, PUBLIC_DOCS.length);
});
```

In the existing `build: publishes exactly the allow-list` test, add `'docs.html'` to the expected pages and assert `assets/banner.png` exists.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w @gorihq/docs-site`
Expected: FAIL (`homePage`, `overviewPage` not exported; nav links differ).

- [ ] **Step 3: Implement**

- `layout`: the four nav links above; brand name `Gori`, `aria-label="Gori home"`; title suffix ` · Gori`.
- `docsSidebar`: the current `docs-side` markup, with the Overview link to `docs.html` (current when `currentFile === 'overview'`). `docPage` uses it.
- `overviewPage`: the `.docs` grid with `docsSidebar(docs, 'overview')`, and an `article.ds-prose.prose` holding `<h1>Documentation</h1>`, the lede, the `.doc-cards`, and the "New here?" block moved from `build.js`. No toc.
- `homePage` copy (exact):
  - Image: `assets/banner.png`, `width="1280" height="320"`, alt `Gori 고리: Korean services. Connected to your agents. AI 에이전트를 현실 세계와 잇는 고리.`
  - Paragraph: `Gori is self-hosted. Deploy it on your own Cloudflare account or with Docker, and your API keys, provider credentials and call records stay on infrastructure you control.`
  - Buttons: primary `Deploy it yourself` → `deployment.html`; secondary `Browse integrations` → `integrations/index.html`.
  - Below: `Prefer a hosted version? <a href="${CLOUD_URL}">Gori Cloud</a> runs it for you.`
- `build.js`: write `index.html` (page `'home'`, description `Gori connects AI agents to Korean services. Self-hosted on Cloudflare or Docker.`), `docs.html` (page `'docs'`, path `docs.html`); copy `docs/assets/banners/readme-banner.png` to `assets/banner.png`. The 404 page gains a second button `Documentation` → `/gori/docs.html`.
- `site.css`: `.home-hero img { width: 100%; height: auto; border-radius: var(--radius-lg, 12px); }` and spacing; reuse `.page-hero`, `.lede`, `.ctas`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w @gorihq/docs-site`
Expected: PASS. The link test passes once Task 2 writes `integrations/index.html`; until then it reports that link as broken, which is expected.

- [ ] **Step 5: Commit**

```bash
git add apps/docs-site
git commit -m "feat(docs-site): add a home page and move the docs overview into the doc layout"
```

### Task 2: Integrations page with filters

**Files:**
- Modify: `apps/docs-site/package.json`, root `package-lock.json` (devDependency)
- Modify: `apps/docs-site/src/render.js` (add `integrationsPage`, `KIND_LABELS`)
- Modify: `apps/docs-site/src/build.js` (write `integrations/index.html`)
- Modify: `apps/docs-site/src/client.js` (filtering)
- Modify: `apps/docs-site/src/site.css` (cards, filter bar)
- Test: `apps/docs-site/test/site.test.js`

**Interfaces:**
- Consumes: `layout` with `page: 'integrations'` (Task 1).
- Produces: `integrationsPage(integrations)` → `{ title: 'Integrations', body }`. Each item: `{ id, kind, name: { en, ko }, description: { en }, tools: [{ id, title, access }] }`, the shape `@gorihq/integrations` exports.
- Produces: `KIND_LABELS = { oauth: 'OAuth sign-in', platform_key: 'Platform key', own_key_only: 'Own key' }`.
- Markup contract for `client.js`: filter bar `#integration-filters` (rendered with `hidden`), containing `input#filter-q` (`type="search"`), `select#filter-kind` (all + the three kinds), `select#filter-access` (`all`, `read`, `write`); each card `article.integration` with `data-kind`, `data-access` (space-separated set of its tools' access values) and `data-search` (lowercased id, English and Korean names, description, tool ids and titles); `p#filter-empty` with `aria-live="polite"`, rendered `hidden`, text `No integrations match these filters.`; and a count `#filter-count`.

- [ ] **Step 1: Write the failing tests**

```js
const SAMPLE = [
  { id: 'acme', kind: 'oauth', name: { en: 'Acme <b>', ko: '애크미' }, description: { en: 'Does "things" & more' },
    tools: [{ id: 'acme.read_x', title: 'Read X', access: 'read' }, { id: 'acme.send_y', title: 'Send Y', access: 'write' }] },
  { id: 'kakao_search', kind: 'platform_key', name: { en: 'Kakao Search', ko: '카카오 검색' }, description: { en: 'Places' },
    tools: [{ id: 'kakao_search.search_places', title: 'Search places', access: 'read' }] },
];

test('integrationsPage: a card per integration with kind, access and search data', () => {
  const { body } = integrationsPage(SAMPLE);
  const cards = [...body.matchAll(/<article class="integration[^"]*"([^>]*)>/g)].map((m) => m[1]);
  assert.equal(cards.length, 2);
  assert.match(cards[0], /data-kind="oauth"/);
  assert.match(cards[0], /data-access="read write"/);
  assert.match(cards[1], /data-search="[^"]*카카오 검색[^"]*kakao_search.search_places/);
  assert.match(body, /OAuth sign-in/);
  assert.match(body, /<code>acme.send_y<\/code>/);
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
  assert.match(body, /id="filter-empty"[^>]*aria-live="polite"/);
});
```

Make `htmlFiles` in the test walk one directory level, so pages are listed as `integrations/index.html`, and the link test resolves a relative `href` against the linking page's directory (`../docs.html` from `integrations/index.html`). Add `'integrations/index.html'` to the allow-list, and a test that the built `integrations/index.html` has one `article.integration` per entry in `@gorihq/integrations`' default export.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w @gorihq/docs-site`
Expected: FAIL (`integrationsPage` not exported).

- [ ] **Step 3: Implement**

- Add the devDependency and run `npm install` at the root so the lockfile links the workspace.
- `integrationsPage`: a `.page-hero` (`Integrations`, lede `Built-in integrations that ship with Gori. Each workspace connects its own accounts and keys.`), then the filter bar and a grid of cards. A card shows the English name, Korean name, kind label, description, and a `<details>` listing tools (`<code>id</code>` and title, with a `read` or `write` mark). Last line: `Want another service? <a href="../integrations.html">Write an integration</a>.` All hrefs on this page are relative to `integrations/`.
- `build.js`: import `@gorihq/integrations`, map to the plain shape, `mkdir` `integrations/`, write the page with `root: '../'`, `page: 'integrations'`, `path: 'integrations/'`.
- `client.js`: if `#integration-filters` exists, remove its `hidden`, and on `input`/`change` show a card when its `data-search` includes the trimmed lowercased query, its `data-kind` equals the kind (or all), and its `data-access` contains the access (or all); toggle `hidden` on cards, update `#filter-count` (`N of M`) and `#filter-empty`.
- `site.css`: filter bar (flex, wraps), card grid (`repeat(auto-fill, minmax(320px, 1fr))`), tool list.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w @gorihq/docs-site`
Expected: PASS.

- [ ] **Step 5: Full checks and commit**

Run from the root: `npm test`, `npm run check`, `npm run lint`, `npm run format:check`. Expected: all pass. Then `npm run build -w @gorihq/docs-site` and open `apps/docs-site/_site/integrations/index.html` to try the filters.

```bash
git add apps/docs-site package-lock.json
git commit -m "feat(docs-site): list the built-in integrations with filters"
```
