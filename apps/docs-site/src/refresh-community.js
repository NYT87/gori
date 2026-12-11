// Refreshes community.json from the npm search for the `gori-integration` keyword.
// Run by hand (the site build makes no network calls): npm run refresh-community -w @gorihq/docs-site
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEARCH_URL =
  'https://registry.npmjs.org/-/v1/search?text=keywords:gori-integration&size=250';
const file = join(dirname(fileURLToPath(import.meta.url)), '../community.json');

/**
 * Merges an npm search response into the current list. Reviewers own `verified`
 * (the reviewed version, or false) and `description.ko`, so they are kept;
 * the rest comes from npm. Packages missing from the search are dropped.
 */
export function mergeCommunity(search, current = []) {
  if (!Array.isArray(search?.objects))
    throw new Error('Unexpected npm search response: no "objects" array');
  // A short page would silently drop listed packages and their review marks.
  if (search.total > search.objects.length)
    throw new Error(
      `npm search returned ${search.objects.length} of ${search.total} packages`,
    );
  const known = new Map(current.map((e) => [e.name, e]));
  const merged = search.objects.map(({ package: p }) => {
    if (typeof p?.name !== 'string' || !p.name)
      throw new Error('Unexpected npm search response: package without a name');
    const old = known.get(p.name);
    const entry = {
      name: p.name,
      description: {
        en: typeof p.description === 'string' ? p.description : '',
        ko: old?.description?.ko ?? '',
      },
      verified: typeof old?.verified === 'string' ? old.verified : false,
    };
    const repository = p.links?.repository;
    if (typeof repository === 'string' && repository.startsWith('https://'))
      entry.repository = repository;
    return entry;
  });
  return merged.sort((a, b) => a.name.localeCompare(b.name));
}

export async function refresh(fetchImpl = fetch) {
  const res = await fetchImpl(SEARCH_URL);
  if (!res.ok) throw new Error(`npm search failed with HTTP ${res.status}`);
  const current = JSON.parse(await readFile(file, 'utf8'));
  const next = mergeCommunity(await res.json(), current);
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = await refresh();
  console.log(`Wrote ${list.length} packages to ${file}`);
}
