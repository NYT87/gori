// Pure rendering helpers for the docs site. No filesystem access, so tests can call them directly.
import { icon } from '@nyt87/icons';
import { Marked, Renderer } from 'marked';

export const REPO = 'https://github.com/NYT87/gori';
export const SITE_URL = 'https://nyt87.github.io/gori/';
export const CLOUD_URL = 'https://nyt87.github.io/gorihq/';

// Allow-list of published docs, in sidebar order. A new file in docs/ is not published until it is listed here.
export const PUBLIC_DOCS = [
  {
    file: 'agents.md',
    summary: 'Connect an AI agent: MCP or tool calling over HTTP.',
  },
  {
    file: 'deployment.md',
    summary: 'Run Gori with Docker, Docker Compose, or Cloudflare Workers.',
  },
  {
    file: 'api.md',
    summary: 'Endpoints, authentication, limits, and every error code.',
  },
  {
    file: 'configuration.md',
    summary: 'Every environment variable for Node, Docker, and Cloudflare.',
  },
  {
    file: 'operations.md',
    summary: 'Running the Node deployment: health checks, upgrades, backups.',
  },
  {
    file: 'custom-mcp.md',
    summary: 'Add a remote MCP server to a workspace: fields, tools, limits.',
  },
  {
    file: 'integrations.md',
    summary: 'Write an integration that adds a provider’s tools to Gori.',
  },
  {
    file: 'development.md',
    summary: 'Repository layout, tests, and how to add a tool.',
  },
  {
    file: 'architecture.md',
    summary:
      'Runtime boundary, module layout, and where the platform is heading.',
  },
];

export const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z]+;/g, '')
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');

export const htmlName = (file) => file.replace(/\.md$/, '.html');

// docs/integrations/<id>.md is the setup guide of a built-in integration, published inside its page (integrations/<id>.html).
const isGuide = (file) => /^integrations\/[a-z][a-z0-9_]*\.md$/.test(file);
const RELATIVE = /^(?![a-z][a-z0-9+.-]*:|#|\/)/i;

/**
 * Rewrite a link found in docs/<fromFile>: a published doc becomes its sibling
 * .html page, any other repository path a GitHub link; absolute and anchor
 * links stay as they are.
 */
export function rewriteDocLink(
  href,
  fromFile = '',
  publicFiles = PUBLIC_DOCS.map((d) => d.file),
) {
  if (!href || /^([a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) return href;
  const [path, hash = ''] = href.split('#');
  const anchor = hash ? `#${hash}` : '';
  const fromDir = fromFile.includes('/')
    ? fromFile.slice(0, fromFile.lastIndexOf('/') + 1)
    : '';
  const segments = [];
  for (const part of `docs/${fromDir}${path}`.split('/')) {
    if (part === '..') segments.pop();
    else if (part && part !== '.') segments.push(part);
  }
  const resolved = segments.join('/');
  const file = resolved.slice(5);
  if (
    resolved.startsWith('docs/') &&
    (publicFiles.includes(file) || isGuide(file))
  )
    return htmlName(file) + anchor;
  return `${REPO}/blob/main/${resolved}${anchor}`;
}

/** Render one Markdown doc: its title (first h1), HTML, and h2 outline. */
// `root` is the path from the page back to the site root, put before every rewritten relative link.
// `demote` drops the first h1 and moves every other heading that many levels down.
// `reserved` lists ids the surrounding page already uses, so a heading with the same text gets a suffix instead.
export function renderDoc(
  markdown,
  fromFile,
  { root = '', reserved = [], demote = 0 } = {},
) {
  let title = '';
  const outline = [];
  const ids = new Map();
  const used = new Set(reserved);
  const marked = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type !== 'link') return;
      const href = rewriteDocLink(token.href, fromFile);
      token.href = root && RELATIVE.test(href) ? root + href : href;
    },
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 1 && !title) {
          title = text;
          return demote ? '' : `<h1>${inner}</h1>\n`;
        }
        depth = Math.min(depth + demote, 6);
        // Repeated headings get -1, -2 ... like GitHub, so anchors stay unique.
        const base = slugify(text);
        let n = ids.get(base) ?? 0;
        let id = n ? `${base}-${n}` : base;
        // A suffixed id may collide with a heading that already has that slug.
        while (used.has(id)) id = `${base}-${++n}`;
        ids.set(base, n + 1);
        used.add(id);
        if (depth === 2) outline.push({ id, text: inner });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
      },
      table(token) {
        // Wide tables scroll inside their own container, never the page.
        return `<div class="ds-table-wrap">${Renderer.prototype.table.call(this, token).replace('<table>', '<table class="ds-table ds-table--wrap">')}</div>\n`;
      },
    },
  });
  const html = marked.parse(markdown);
  return { title: title || fromFile, html, outline };
}

// The theme toggle carries both icons; client.js only shows the one for the current theme.
const THEME_ICONS = `${icon('sun').replace('<svg ', '<svg data-theme-icon="dark" ')}${icon('moon').replace('<svg ', '<svg data-theme-icon="light"')}`;
const ARROW = icon('arrow-right');

/** Full HTML document around a body. `root` is the relative path back to the site root ('', '../', or '/gori/'). */
export function layout({ title, description, root, page, body, path }) {
  const link = (href, label, current) =>
    `<a class="ds-header__link" href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  const nav = [
    link(`${root}index.html`, 'Home', page === 'home'),
    link(`${root}docs.html`, 'Documentation', page === 'docs'),
    link(
      `${root}integrations/index.html`,
      'Integrations',
      page === 'integrations',
    ),
    link(`${root}community.html`, 'Community', page === 'community'),
    link(CLOUD_URL, 'Gori Cloud', false),
  ].join('');
  const fullTitle = `${title} · Gori`;
  return `<!doctype html>
<html lang="en" data-accent="gori">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${SITE_URL}${path}">
<link rel="icon" href="${root}assets/favicon.svg" type="image/svg+xml">
<script>try{var t=localStorage.getItem('gori-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<link rel="stylesheet" href="${root}assets/fonts.css">
<link rel="stylesheet" href="${root}assets/tokens.css">
<link rel="stylesheet" href="${root}assets/ds.css">
<link rel="stylesheet" href="${root}assets/gori-theme.css">
<link rel="stylesheet" href="${root}assets/site.css">
</head>
<body class="page-${page}">
<a class="ds-skip" href="#main">Skip to content</a>
<header class="ds-header ds-header--sticky">
  <div class="ds-container ds-header__bar">
    <a class="ds-brand" href="${root}index.html" aria-label="Gori home"><span class="ds-brand__mark" aria-hidden="true"><img src="${root}assets/favicon.svg" alt="" width="28" height="28"></span><span class="ds-brand__name">Gori</span></a>
    <nav class="ds-header__nav" aria-label="Primary">${nav}</nav>
    <div class="ds-header__actions">
      <a class="ds-btn ds-btn--ghost ds-btn--icon-only ds-btn--md" href="${REPO}" aria-label="GitHub" title="GitHub">${icon('github')}</a>
      <button class="ds-btn ds-btn--ghost ds-btn--icon-only ds-btn--md" type="button" id="theme-toggle" aria-label="Switch theme">${THEME_ICONS}</button>
      <button class="ds-header__menu" type="button" aria-expanded="false" aria-controls="nav-panel" aria-label="Open navigation menu" data-label-open="Open navigation menu" data-label-close="Close navigation menu"><span class="ds-header__burger" aria-hidden="true"></span></button>
    </div>
  </div>
  <nav id="nav-panel" class="ds-header__panel" aria-label="Primary (menu)" hidden><div class="ds-container">${nav}</div></nav>
</header>
<main id="main">
${body}
</main>
<footer class="ds-footer">
  <div class="ds-container ds-footer__bar">
    <p class="ds-footer__credit">Gori core is open source under Apache-2.0. © 2026 Gori from <a class="ds-footer__link ds-footer__link--inline" href="https://nyt87.github.io">nyt87</a></p>
  </div>
</footer>
<script type="module" src="${root}assets/menu.js"></script>
<script src="${root}assets/client.js" defer></script>
</body>
</html>
`;
}

/** The docs sidebar: Overview, then every published doc. `current` is a doc file or 'overview'. */
export function docsSidebar(docs, current) {
  const item = (href, label, on) =>
    `<a class="ds-nav__link" href="${href}"${on ? ' aria-current="page"' : ''}>${label}</a>`;
  const links = docs
    .map((d) => item(htmlName(d.file), escapeHtml(d.title), d.file === current))
    .join('');
  return `<nav class="docs-side ds-nav" aria-label="Documentation">${item('docs.html', 'Overview', current === 'overview')}${links}</nav>`;
}

/** Docs page: sidebar, article, and the "On this page" outline. */
export function docPage({ file, markdown, docs }) {
  const { title, html, outline } = renderDoc(markdown, file);
  const toc = outline.length
    ? `<nav class="toc" aria-label="On this page"><div class="eyebrow">On this page</div>${outline.map((o) => `<a href="#${o.id}">${o.text}</a>`).join('')}</nav>`
    : '';
  const body = `<div class="docs ds-container">
  ${docsSidebar(docs, file)}
  <article class="ds-prose prose">
    ${html}
    <p class="edit"><a href="${REPO}/blob/main/docs/${file}">Edit this page on GitHub</a></p>
  </article>
  ${toc}
</div>`;
  return { title, body };
}

/** Docs overview: the doc layout with a card per published doc. */
export function overviewPage(docs) {
  const cards = docs
    .map(
      (d) =>
        `<a class="doc-card ds-card" href="${htmlName(d.file)}"><strong>${escapeHtml(d.title)}</strong><span>${escapeHtml(d.summary)}</span></a>`,
    )
    .join('\n');
  const body = `<div class="docs ds-container">
  ${docsSidebar(docs, 'overview')}
  <article class="ds-prose prose overview">
    <h1>Documentation</h1>
    <p class="lede">Connecting agents, the API reference, configuration, operations, and the development guide.</p>
    <div class="doc-cards">${cards}</div>
    <h2 id="new-here">New here?</h2>
    <p>Start with the quick start in the README, then connect your agent with the agent guide.</p>
    <a class="more-link" href="${REPO}#local-development">Read the quick start on GitHub${ARROW}</a>
  </article>
</div>`;
  return { title: 'Documentation', body };
}

/** Home page: the banner, what self-hosting means, and where to go next. */
export function homePage() {
  const body = `<section class="page-hero home-hero">
  <div class="ds-container">
    <div class="brand-banner"><div><div class="wordmark">Gori <span class="ko" lang="ko">고리</span></div><h1 class="banner-title">Korean services.<br>Connected to your agents.</h1><p class="banner-ko" lang="ko">AI 에이전트를 현실 세계와 잇는 고리.</p></div><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="none" stroke="var(--fg)" stroke-width="4" stroke-linecap="round" stroke-dasharray="250.81767632271192 301.59289474462014" transform="rotate(-14.695773755934905 50 50)"/><circle cx="50" cy="50" r="48" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-dasharray="33.17521842190821 301.59289474462014" transform="rotate(-64.8 50 50)"/></svg></div>
    <p class="lede">Gori is self-hosted. Deploy it on your own Cloudflare account or with Docker, and your API keys, provider credentials and call records stay on infrastructure you control.</p>
    <div class="ctas">
      <a class="ds-btn ds-btn--primary ds-btn--lg" href="deployment.html">Deploy it yourself</a>
      <a class="ds-btn ds-btn--secondary ds-btn--lg" href="integrations/index.html">Browse integrations</a>
    </div>
    <p class="cloud-note">Prefer a hosted version? <a href="${CLOUD_URL}">Gori Cloud</a> runs it for you.</p>
  </div>
</section>`;
  return { title: 'Gori', body };
}

export const KIND_LABELS = {
  oauth: 'OAuth sign-in',
  platform_key: 'Platform key',
  own_key_only: 'Own key',
  keyless: 'No key needed',
};

/** Integrations list: one card per integration, with filters client.js turns on. */
export function integrationsPage(integrations) {
  const option = (value, label) => `<option value="${value}">${label}</option>`;
  const cards = integrations
    .map((i) => {
      const access = [...new Set(i.tools.map((t) => t.access))].sort();
      const search = [
        i.id,
        i.name.en,
        i.name.ko,
        i.description.en,
        i.description.ko ?? '',
        ...i.tools.flatMap((t) => [t.id, t.title]),
      ]
        .join(' ')
        .toLowerCase();
      const tools = i.tools
        .map(
          (t) =>
            `<li><code>${escapeHtml(t.id)}</code> <span>${escapeHtml(t.title)}</span> <span class="ds-badge${t.access === 'write' ? ' ds-badge--warn' : ''}">${escapeHtml(t.access)}</span></li>`,
        )
        .join('');
      const count = `${i.tools.length} tool${i.tools.length === 1 ? '' : 's'}`;
      return `<article class="integration ds-card" data-kind="${escapeHtml(i.kind)}" data-access="${access.join(' ')}" data-search="${escapeHtml(search)}">
  <header><h2><a href="${escapeHtml(i.id)}.html">${escapeHtml(i.name.en)}</a></h2><span class="ko" lang="ko">${escapeHtml(i.name.ko)}</span></header>
  <p class="kind"><span class="ds-badge ds-badge--accent">${escapeHtml(KIND_LABELS[i.kind] ?? i.kind)}</span>${i.note ? ` <span class="ds-badge">${escapeHtml(i.note)}</span>` : ''}</p>
  <p>${escapeHtml(i.description.en)}</p>
  <details><summary>${count}</summary><ul class="tools">${tools}</ul></details>
</article>`;
    })
    .join('\n');
  const body = `<section class="page-hero" aria-labelledby="integrations-h">
  <div class="ds-container">
    <div class="eyebrow">Integrations</div>
    <h1 id="integrations-h">Integrations</h1>
    <p class="lede">Built-in integrations that ship with Gori. Each workspace connects its own accounts and keys.</p>
  </div>
</section>
<section aria-label="Integration list">
  <div class="ds-container integrations">
    <div id="integration-filters" class="filters" role="search" hidden>
      <label class="ds-field">Search<input id="filter-q" type="search" placeholder="Name, service or tool" autocomplete="off"></label>
      <label class="ds-field">Sign-in<select id="filter-kind">${option('all', 'All')}${Object.entries(
        KIND_LABELS,
      )
        .map(([k, v]) => option(k, v))
        .join('')}</select></label>
      <label class="ds-field">Tools<select id="filter-access">${option('all', 'All')}${option('read', 'Has read tools')}${option('write', 'Has write tools')}</select></label>
      <p id="filter-count" class="count" aria-live="polite"></p>
    </div>
    <div class="integration-grid">${cards}</div>
    <p class="more">Want another service? <a href="../integrations.html">Write an integration</a>, or see <a href="../community.html">community integrations</a>.</p>
  </div>
</section>`;
  return { title: 'Integrations', body };
}

/** Community page: npm packages with the gori-integration keyword, from the checked-in community.json. */
export function communityPage(packages) {
  const rank = (p) =>
    (typeof p.verified === 'string' ? 0 : 2) +
    (p.name.startsWith('@gorihq/') ? 0 : 1);
  const sorted = [...packages].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
  const cards = sorted
    .map((p) => {
      const ko = p.description?.ko
        ? `<p><span class="ko" lang="ko">${escapeHtml(p.description.ko)}</span></p>`
        : '';
      const repo = /^https:\/\//.test(p.repository ?? '')
        ? `<p><a href="${escapeHtml(p.repository)}">Repository</a></p>`
        : '';
      const mark =
        typeof p.verified === 'string'
          ? `<p class="kind"><span class="ds-badge ds-badge--accent">Verified ${escapeHtml(p.verified)} <span class="ko" lang="ko">검토됨</span></span></p>`
          : '';
      return `<article class="integration ds-card">
  <header><h2><a href="https://www.npmjs.com/package/${escapeHtml(p.name)}">${escapeHtml(p.name)}</a></h2></header>
  ${mark}
  <p>${escapeHtml(p.description?.en ?? '')}</p>
  ${ko}
  ${repo}
</article>`;
    })
    .join('\n');
  const body = `<section class="page-hero" aria-labelledby="community-h">
  <div class="ds-container">
    <div class="eyebrow">Community</div>
    <h1 id="community-h">Community integrations <span class="ko" lang="ko">커뮤니티 연동</span></h1>
    <p class="lede">npm packages with the <code>gori-integration</code> keyword. Only those marked Verified were reviewed by Gori, at the version shown; read any other package or version before you install it. <span class="ko" lang="ko"><code>gori-integration</code> 키워드가 붙은 npm 패키지입니다. 검토됨 표시가 있는 패키지만 표시된 버전으로 Gori가 검토했습니다. 그 밖의 패키지나 버전은 설치하기 전에 코드를 직접 확인하세요.</span></p>
  </div>
</section>
<section aria-label="Community integrations">
  <div class="ds-container integrations">
    <div class="integration-grid">${cards || '<p>No packages yet. <span class="ko" lang="ko">아직 패키지가 없습니다.</span></p>'}</div>
    <p class="more">Publishing your own? See <a href="integrations.html">Writing an integration</a>. <span class="ko" lang="ko">직접 만들려면 <a href="integrations.html">연동 작성 가이드</a>를 보세요.</span></p>
  </div>
</section>`;
  return { title: 'Community integrations', body };
}

const text = (value) => (typeof value === 'string' ? value : (value?.en ?? ''));

// One input property's type as a reader would write it: string, integer, array of string, "a" | "b".
function typeOf(schema = {}) {
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (schema.type === 'array') return `array of ${typeOf(schema.items)}`;
  if (Array.isArray(schema.type)) return schema.type.join(' | ');
  if (schema.oneOf || schema.anyOf)
    return (schema.oneOf ?? schema.anyOf).map(typeOf).join(' | ');
  return schema.type ?? 'any';
}

function inputsTable(input) {
  const properties = Object.entries(input?.properties ?? {});
  if (!properties.length) return '<p class="no-inputs">No inputs.</p>';
  const required = new Set(input.required ?? []);
  const rows = properties
    .map(
      ([name, schema]) =>
        `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(typeOf(schema))}</td><td>${required.has(name) ? 'Yes' : ''}</td><td>${escapeHtml(schema.description ?? '')}</td></tr>`,
    )
    .join('');
  return `<div class="ds-table-wrap"><table class="ds-table ds-table--wrap"><thead><tr><th>Input</th><th>Type</th><th>Required</th><th>Description</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function toolSection(t) {
  const badges = [
    `<span class="ds-badge${t.access === 'write' ? ' ds-badge--warn' : ''}">${escapeHtml(t.access)}</span>`,
    t.approval === 'required' &&
      '<span class="ds-badge ds-badge--accent">approval required</span>',
    t.destructive && '<span class="ds-badge ds-badge--warn">destructive</span>',
  ]
    .filter(Boolean)
    .join(' ');
  const scope = [t.scope ?? []].flat();
  const facts = [
    `MCP name <code>${escapeHtml(t.id.replaceAll('.', '_'))}</code>`,
    scope.length &&
      `Needs ${scope.map((s) => `<code>${escapeHtml(s)}</code>`).join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return `<section class="tool" id="${escapeHtml(t.id)}">
  <h3><a class="anchor" href="#${escapeHtml(t.id)}" aria-hidden="true" tabindex="-1">#</a><code>${escapeHtml(t.id)}</code></h3>
  <p class="tool-title">${escapeHtml(t.title)} <span class="ko" lang="ko">${escapeHtml(t.description ?? '')}</span> ${badges}</p>
  <p>${escapeHtml(t.summary ?? '')}</p>
  <p class="tool-facts">${facts}</p>
  ${inputsTable(t.input)}
</section>`;
}

// What the code already says about a key: each field's label and where to find it, and the operator hint.
function credentialsList(i) {
  const fields = (i.credentials ?? []).map((c) =>
    typeof c === 'string' ? { name: c } : c,
  );
  if (!fields.length) return '';
  const items = fields
    .map(
      (f) =>
        `<li><code>${escapeHtml(f.name)}</code>${f.label ? ` — ${escapeHtml(text(f.label))}` : ''}${f.hint ? `<br><span class="hint">${escapeHtml(text(f.hint))}</span>` : ''}</li>`,
    )
    .join('');
  return `<h3 id="key-fields">Key fields</h3><ul class="key-fields">${items}</ul>`;
}

/**
 * One integration's page: what it is, its setup guide (docs/integrations/<id>.md, rendered without its h1) and every tool
 * with its inputs. `guide` is that file's Markdown, or empty when there is none; `all` lists every integration for the sidebar.
 */
export function integrationPage(i, guide = '', all = [i]) {
  const side = `<nav class="docs-side ds-nav" aria-label="Integrations"><a class="ds-nav__link" href="index.html">All integrations</a>${all.map((o) => `<a class="ds-nav__link" href="${escapeHtml(o.id)}.html"${o.id === i.id ? ' aria-current="page"' : ''}>${escapeHtml(o.name.en)}</a>`).join('')}</nav>`;
  const file = `integrations/${i.id}.md`;
  const setup = guide
    ? renderDoc(
        // The page's h1 is the integration; the guide's sections sit under Setup, one level down.
        guide,
        file,
        {
          demote: 1,
          root: '../',
          reserved: [
            'setup',
            'tools',
            'key-fields',
            ...i.tools.map((t) => t.id),
          ],
        },
      ).html
    : '';
  const tools = i.tools.map(toolSection).join('\n');
  const count = `${i.tools.length} tool${i.tools.length === 1 ? '' : 's'}`;
  const body = `<div class="docs ds-container integration-page">
  ${side}
  <article class="ds-prose prose">
    <h1>${escapeHtml(i.name.en)} <span class="ko" lang="ko">${escapeHtml(i.name.ko)}</span></h1>
    <p class="kind"><span class="ds-badge ds-badge--accent">${escapeHtml(KIND_LABELS[i.kind] ?? i.kind)}</span>${i.note ? ` <span class="ds-badge">${escapeHtml(i.note)}</span>` : ''} <code>${escapeHtml(i.id)}</code> · ${count}</p>
    <p class="lede">${escapeHtml(text(i.description))}</p>
    <h2 id="setup"><a class="anchor" href="#setup" aria-hidden="true" tabindex="-1">#</a>Setup</h2>
    ${credentialsList(i)}
    ${setup}
    <h2 id="tools"><a class="anchor" href="#tools" aria-hidden="true" tabindex="-1">#</a>Tools</h2>
    ${tools}
    ${guide ? `<p class="edit"><a href="${REPO}/blob/main/docs/${file}">Edit this setup guide on GitHub</a></p>` : ''}
  </article>
  <nav class="toc" aria-label="On this page"><div class="eyebrow">On this page</div><a href="#setup">Setup</a><a href="#tools">Tools</a>${i.tools.map((t) => `<a href="#${escapeHtml(t.id)}"><code>${escapeHtml(t.id)}</code></a>`).join('')}</nav>
</div>`;
  return { title: i.name.en, body };
}
