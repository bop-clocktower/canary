/**
 * Writes the published docs into `src/content/docs/`, where Starlight reads
 * them. The folder is generated on every build and never committed: edit the
 * files under the repo's `docs/`.
 *
 *   node sync-docs.mjs [out]
 */
import {
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { convertPage } from './convert.mjs';
import { PAGES } from './pages.mjs';

const SITE = join(import.meta.dirname, '..');
const REPO_ROOT = join(SITE, '..');
const OUT = process.argv[2] ?? join(SITE, 'src', 'content', 'docs');

const context = {
  urls: new Map(PAGES.map(({ src, slug }) => [src, `/${slug}/`])),
  kindOf(path) {
    const stat = statSync(join(REPO_ROOT, path), { throwIfNoEntry: false });
    if (!stat) return null;
    return stat.isDirectory() ? 'dir' : 'file';
  },
};

const errors = [];
const written = [];
for (const page of PAGES) {
  try {
    const markdown = readFileSync(join(REPO_ROOT, page.src), 'utf8');
    written.push([page.slug, convertPage(markdown, page, context)]);
  } catch (error) {
    errors.push(error.message);
  }
}
if (errors.length) {
  console.error(`sync-docs: nothing written\n${errors.join('\n')}`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
for (const [slug, text] of written) {
  const file = join(OUT, `${slug}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
console.log(`sync-docs: ${written.length} pages`);
