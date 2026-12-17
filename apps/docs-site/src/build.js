// Builds docs/ into static HTML for GitHub Pages.
// Usage: npm run build -w @gorihq/docs-site [-- <outDir>]   (default: apps/docs-site/_site)
import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import builtIn from '@gorihq/integrations';
import coupang from '@gorihq/integration-coupang';
import naverCommerce from '@gorihq/integration-naver-commerce';
import {
  PUBLIC_DOCS,
  communityPage,
  docPage,
  homePage,
  htmlName,
  integrationPage,
  integrationsPage,
  layout,
  overviewPage,
} from './render.js';

// Listed with the built-ins, but its own npm package that only Node operators install; the pages say so.
const integrations = [
  ...builtIn,
  { ...naverCommerce, note: 'Separate package, Node only' },
  { ...coupang, note: 'Separate package, Node only' },
];

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, '..');
const docsDir = resolve(siteRoot, '../../docs');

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

  const overview = overviewPage(docs);
  await write(
    'docs.html',
    layout({
      title: overview.title,
      description:
        'Gori documentation: API, configuration, operations, and development.',
      root: '',
      page: 'docs',
      body: overview.body,
      path: 'docs.html',
    }),
  );
  await write(
    'index.html',
    layout({
      title: 'Gori',
      description:
        'Gori connects AI agents to Korean services. Self-hosted on Cloudflare or Docker.',
      root: '',
      page: 'home',
      body: homePage().body,
      path: '',
    }),
  );

  // Built at build time from the installed package, so the pages fetch nothing.
  await mkdir(join(outDir, 'integrations'));
  for (const integration of integrations) {
    // Every built-in integration has a setup guide; a missing one fails the build.
    const guide = await readFile(
      join(docsDir, 'integrations', `${integration.id}.md`),
      'utf8',
    );
    const page = integrationPage(integration, guide, integrations);
    await write(
      `integrations/${integration.id}.html`,
      layout({
        title: page.title,
        description: `${page.title} in Gori: setup and tools.`,
        root: '../',
        page: 'integrations',
        body: page.body,
        path: `integrations/${integration.id}.html`,
      }),
    );
  }
  const list = integrationsPage(
    integrations.map((i) => ({
      id: i.id,
      kind: i.kind,
      note: i.note,
      name: i.name,
      description: i.description,
      tools: i.tools.map(({ id, title, access }) => ({ id, title, access })),
    })),
  );
  await write(
    'integrations/index.html',
    layout({
      title: list.title,
      description:
        'The integrations that ship with Gori, with their sign-in type and tools.',
      root: '../',
      page: 'integrations',
      body: list.body,
      path: 'integrations/',
    }),
  );

  // Checked in and refreshed by hand (npm run refresh-community), so the build makes no network call.
  const community = communityPage(
    JSON.parse(await readFile(join(siteRoot, 'community.json'), 'utf8')),
  );
  await write(
    'community.html',
    layout({
      title: community.title,
      description:
        'npm packages with the gori-integration keyword, with a mark for the ones Gori reviewed.',
      root: '',
      page: 'community',
      body: community.body,
      path: 'community.html',
    }),
  );

  // GitHub Pages serves 404.html for any unknown path, so it uses absolute links (the depth is unknown).
  const notFound = `<section class="page-hero"><div class="ds-container">
  <div class="eyebrow">404</div>
  <h1>This page isn't here.</h1>
  <p class="lede">The link may be old, or the page moved. Try the home page or the documentation.</p>
  <div class="ctas"><a class="ds-btn ds-btn--primary ds-btn--lg" href="/gori/">Home</a><a class="ds-btn ds-btn--secondary ds-btn--lg" href="/gori/docs.html">Documentation</a></div>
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
  // The Gori mark is the dashboard's logo, copied rather than duplicated in git.
  await copyFile(
    join(siteRoot, '../dashboard/public/favicon.svg'),
    join(outDir, 'assets/favicon.svg'),
  );
  await writeFile(join(outDir, '.nojekyll'), '');
  return { outDir, pages: written };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] ? resolve(process.argv[2]) : undefined;
  const { outDir, pages } = await build(out);
  console.log(`Built ${pages.length} pages into ${outDir}`);
}
