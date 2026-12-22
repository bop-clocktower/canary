/**
 * The leak gate's file list, computed rather than kept by hand (#2046).
 *
 * `scripts/check_removed_symbols.mjs` is not one file. It imports modules by
 * relative path, and they import others, so a copy of the script alone dies
 * with `ERR_MODULE_NOT_FOUND`. Three lists of "the files the gate needs" used
 * to exist: the adopter instructions in canary-setup-harness's SKILL.md and
 * two fixture copies in the tests. Each went stale whenever the gate gained
 * or dropped an import. This walks the real import graph instead, so the tests
 * copy exactly what the gate loads and `leak-gate-copy-list.test.ts` holds the
 * SKILL.md list to the same answer.
 *
 * Offline: reads source text and resolves relative specifiers by path. Bare
 * specifiers (`node:fs`, packages) are not files an adopter copies, so they
 * are skipped. A specifier that resolves to no file throws: a walker that
 * quietly drops what it cannot find would under-report the closure, and an
 * under-reported closure is the bug this exists to prevent.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The gate's entry point, repo-relative. */
export const GATE_ENTRY = 'scripts/check_removed_symbols.mjs';

/**
 * Relative specifiers in a module's source. Three forms create an edge:
 * `import … from './x'` / `export … from './x'` (any line breaks before
 * `from`), the side-effect `import './x'`, and the dynamic `import('./x')`.
 */
function relativeSpecifiers(source: string): string[] {
  const forms = [
    /\bfrom\s*['"](\.\.?\/[^'"]+)['"]/g,
    /\bimport\s*['"](\.\.?\/[^'"]+)['"]/g,
    /\bimport\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g,
  ];
  return forms.flatMap((re) => [...source.matchAll(re)].map((m) => m[1]!));
}

/**
 * Every file `entry` loads through relative imports, itself included, as
 * sorted repo-relative POSIX paths. `root` is a seam for the walker's own test.
 */
export function importClosure(
  entry: string,
  root: string = REPO_ROOT,
): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const rel = queue.pop()!;
    if (seen.has(rel)) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      throw new Error(`import closure: ${rel} does not exist under ${root}`);
    }
    seen.add(rel);
    for (const spec of relativeSpecifiers(readFileSync(abs, 'utf8'))) {
      queue.push(posix.normalize(posix.join(posix.dirname(rel), spec)));
    }
  }
  return [...seen].sort();
}

/** The leak gate's full closure in this repo. */
export function leakGateFiles(): string[] {
  return importClosure(GATE_ENTRY);
}
