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
  if (resolved.startsWith('docs/') && publicFiles.includes(resolved.slice(5)))
    return htmlName(resolved.slice(5)) + anchor;
  return `${REPO}/blob/main/${resolved}${anchor}`;
}

/** Render one Markdown doc: its title (first h1), HTML, and h2 outline. */
export function renderDoc(markdown, fromFile) {
  let title = '';
  const outline = [];
  const ids = new Map();
  const used = new Set();
  const marked = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type === 'link')
        token.href = rewriteDocLink(token.href, fromFile);
    },
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 1 && !title) {
          title = text;
          return `<h1>${inner}</h1>\n`;
        }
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
export const ARROW = icon('arrow-right');

/** Full HTML document around a body. `root` is the relative path back to the site root ('', '../', or '/gori/'). */
export function layout({ title, description, root, page, body, path }) {
  const nav = [
    `<a class="ds-header__link" href="${root}index.html"${page === 'docs' ? ' aria-current="page"' : ''}>Documentation</a>`,
    `<a class="ds-header__link" href="${CLOUD_URL}">Gori Cloud</a>`,
  ].join('');
  const fullTitle = `${title} · Gori docs`;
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
    <a class="ds-brand" href="${root}index.html" aria-label="Gori documentation"><span class="ds-brand__mark" aria-hidden="true"><img src="${root}assets/favicon.svg" alt="" width="28" height="28"></span><span class="ds-brand__name">Gori docs</span></a>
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

/** Docs page: sidebar, article, and the "On this page" outline. */
export function docPage({ file, markdown, docs }) {
  const { title, html, outline } = renderDoc(markdown, file);
  const side = docs
    .map(
      (d) =>
        `<a class="ds-nav__link" href="${htmlName(d.file)}"${d.file === file ? ' aria-current="page"' : ''}>${escapeHtml(d.title)}</a>`,
    )
    .join('');
  const toc = outline.length
    ? `<nav class="toc" aria-label="On this page"><div class="eyebrow">On this page</div>${outline.map((o) => `<a href="#${o.id}">${o.text}</a>`).join('')}</nav>`
    : '';
  const body = `<div class="docs ds-container">
  <nav class="docs-side ds-nav" aria-label="Documentation"><a class="ds-nav__link" href="index.html">Overview</a>${side}</nav>
  <article class="ds-prose prose">
    ${html}
    <p class="edit"><a href="${REPO}/blob/main/docs/${file}">Edit this page on GitHub</a></p>
  </article>
  ${toc}
</div>`;
  return { title, body };
}
