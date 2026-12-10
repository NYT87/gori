// Builds docs/ into static HTML for GitHub Pages.
// Usage: npm run build -w @gorihq/docs-site [-- <outDir>]   (default: apps/docs-site/_site)
import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARROW,
  PUBLIC_DOCS,
  REPO,
  docPage,
  escapeHtml,
  htmlName,
  layout,
} from './render.js';

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, '..');
const docsDir = resolve(siteRoot, '../../docs');

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#020617"/><circle cx="16" cy="16" r="9.5" fill="none" stroke="#F8FAFC" stroke-width="3" stroke-linecap="round" stroke-dasharray="44 60" transform="rotate(-20 16 16)"/><circle cx="16" cy="16" r="9.5" fill="none" stroke="#22C55E" stroke-width="3" stroke-linecap="round" stroke-dasharray="5.5 60" transform="rotate(-64 16 16)"/></svg>
`;

const FONTS = [
  ['ibm-plex-sans', [400, 500, 600]],
  ['ibm-plex-sans-kr', [400, 500, 600]],
  ['jetbrains-mono', [400, 500]],
];

const resolveAsset = (spec) => fileURLToPath(import.meta.resolve(spec));

export async function build(outDir = join(siteRoot, '_site')) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'assets/fonts'), { recursive: true });
  await mkdir(join(outDir, 'assets/licenses'), { recursive: true });
  const written = [];
  const write = async (path, html) => {
    await writeFile(join(outDir, path), html);
    written.push(path);
  };

  const docs = [];
  for (const d of PUBLIC_DOCS) {
    const markdown = await readFile(join(docsDir, d.file), 'utf8');
    const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? d.file;
    docs.push({ ...d, title, markdown });
  }
  for (const d of docs) {
    const { title, body } = docPage({
      file: d.file,
      markdown: d.markdown,
      docs,
    });
    await write(
      htmlName(d.file),
      layout({
        title,
        description: d.summary,
        root: '',
        page: 'docs',
        body,
        path: htmlName(d.file),
      }),
    );
  }

  const cards = docs
    .map(
      (d) =>
        `<a class="doc-card ds-card" href="${htmlName(d.file)}"><strong>${escapeHtml(d.title)}</strong><span>${escapeHtml(d.summary)}</span></a>`,
    )
    .join('\n');
  const indexBody = `<section class="page-hero" aria-labelledby="docs-h">
  <div class="ds-container">
    <div class="eyebrow">Documentation</div>
    <h1 id="docs-h">Gori documentation</h1>
    <p class="lede">Connecting agents, the API reference, configuration, operations, and the development guide.</p>
  </div>
</section>
<section aria-label="Documents">
  <div class="ds-container" style="display:grid;gap:32px">
    <div class="doc-cards">${cards}</div>
    <div>
      <h2 class="ds-section__title" style="font-size:22px">New here?</h2>
      <p class="lede">Start with the quick start in the README, then connect your agent with the agent guide.</p>
      <a class="more-link" href="${REPO}#local-development">Read the quick start on GitHub${ARROW}</a>
    </div>
  </div>
</section>`;
  await write(
    'index.html',
    layout({
      title: 'Documentation',
      description:
        'Gori documentation: API, configuration, operations, and development.',
      root: '',
      page: 'docs',
      body: indexBody,
      path: '',
    }),
  );

  // GitHub Pages serves 404.html for any unknown path, so it uses absolute links (the depth is unknown).
  const notFound = `<section class="page-hero"><div class="ds-container">
  <div class="eyebrow">404</div>
  <h1>This page isn't here.</h1>
  <p class="lede">The link may be old, or the page moved. Try the documentation index.</p>
  <div class="ctas"><a class="ds-btn ds-btn--primary ds-btn--lg" href="/gori/">Documentation</a></div>
</div></section>`;
  await write(
    '404.html',
    layout({
      title: 'Not found',
      description: 'Page not found.',
      root: '/gori/',
      page: '404',
      body: notFound,
      path: '404.html',
    }),
  );

  // Styles, the menu script and fonts all ship from this site, so pages make no third-party request.
  await copyFile(
    resolveAsset('@nyt87/tokens/tokens.css'),
    join(outDir, 'assets/tokens.css'),
  );
  await copyFile(
    resolveAsset('@nyt87/ui/styles.css'),
    join(outDir, 'assets/ds.css'),
  );
  await copyFile(
    resolveAsset('@nyt87/ui/menu'),
    join(outDir, 'assets/menu.js'),
  );
  await copyFile(
    resolveAsset('@nyt87/tokens/themes/gori.css'),
    join(outDir, 'assets/gori-theme.css'),
  );
  // Only woff2 ships; fontsource's unicode ranges mean a page downloads just the subsets it uses.
  let fontCss = '';
  for (const [name, weights] of FONTS) {
    for (const weight of weights) {
      const cssPath = resolveAsset(`@fontsource/${name}/${weight}.css`);
      const css = (await readFile(cssPath, 'utf8')).replace(
        /, url\(\.\/files\/[^)]+\.woff\) format\('woff'\)/g,
        '',
      );
      for (const [, file] of css.matchAll(/url\(\.\/files\/([^)]+)\)/g))
        await copyFile(
          join(dirname(cssPath), 'files', file),
          join(outDir, 'assets/fonts', file),
        );
      fontCss += css.replaceAll('./files/', 'fonts/');
    }
    await copyFile(
      resolveAsset(`@fontsource/${name}/LICENSE`),
      join(outDir, `assets/licenses/${name}.txt`),
    );
  }
  await writeFile(join(outDir, 'assets/fonts.css'), fontCss);
  const iconsDir = join(dirname(resolveAsset('@nyt87/icons')), '..');
  await copyFile(
    join(iconsDir, 'THIRD-PARTY-NOTICES.md'),
    join(outDir, 'assets/licenses/icons-third-party.md'),
  );
  await copyFile(
    join(iconsDir, 'LICENSE'),
    join(outDir, 'assets/licenses/nyt87-design-system.txt'),
  );
  await copyFile(join(here, 'site.css'), join(outDir, 'assets/site.css'));
  await copyFile(join(here, 'client.js'), join(outDir, 'assets/client.js'));
  await writeFile(join(outDir, 'assets/favicon.svg'), FAVICON);
  await writeFile(join(outDir, '.nojekyll'), '');
  return { outDir, pages: written };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] ? resolve(process.argv[2]) : undefined;
  const { outDir, pages } = await build(out);
  console.log(`Built ${pages.length} pages into ${outDir}`);
}
