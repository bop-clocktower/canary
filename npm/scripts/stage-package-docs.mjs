#!/usr/bin/env node
// Stage the repo-root README.md and LICENSE into npm/ so the published package
// ships them (#2086). npm only packs a README/LICENSE found in the package
// directory, and without one npmjs.com shows "This package does not have a
// README". Copied, not committed twice: the root files are the only source and
// the copies are gitignored. Runs as `prepack`; `--clean` (as `postpack`)
// removes the copies again.
import { copyFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(pkgDir, '..');
const clean = process.argv.includes('--clean');

for (const doc of ['README.md', 'LICENSE']) {
  const to = join(pkgDir, doc);
  if (clean) rmSync(to, { force: true });
  else copyFileSync(join(repoRoot, doc), to);
}
