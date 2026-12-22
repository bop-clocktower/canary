/**
 * Denominator tests for `scripts/check_doc_fences.mjs` (#1941).
 *
 * The script backs the required check "Code fences open and close correctly".
 * It used to print "clean" and exit 0 even when it scanned zero Markdown files.
 * Because of that, a moved docs tree or a renamed scan root would turn the
 * required check into a pass that read nothing. A zero denominator is an
 * abstention (ADR 0009), so the script must exit 3 and say so.
 *
 * Each case builds a throwaway tree and points the script at it with
 * `--root`. A planted offender and a clean control sit beside the empty
 * case, so the suite can't pass when the gate always fails or always passes.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'check_doc_fences.mjs');
const FENCE = '```';

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'doc-fences-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body, 'utf-8');
  }
  return root;
}

function run(root: string): { status: number; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', root], {
    encoding: 'utf8',
  });
  return { status: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

describe('check_doc_fences denominator (#1941)', () => {
  it('abstains with exit 3 when no Markdown file is in scope', () => {
    const r = run(tree({ 'docs/notes.txt': 'not markdown\n' }));
    expect(r.status).toBe(3);
    expect(r.out).toMatch(/ABSTAINED/);
    expect(r.out).toMatch(/0 Markdown files/);
    expect(r.out).not.toMatch(/clean/);
  });

  it('reports clean with the number of files it checked', () => {
    const r = run(
      tree({
        'docs/a.md': `# A\n\n${FENCE}ts\nconst x = 1;\n${FENCE}\n`,
        'README.md': '# R\n',
      }),
    );
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/clean/);
    expect(r.out).toMatch(/2 Markdown files/);
  });

  it('still fails on a fence closed with a language tag', () => {
    const r = run(
      tree({ 'docs/bad.md': `${FENCE}ts\nconst x = 1;\n${FENCE}text\n` }),
    );
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/docs\/bad\.md:3: closing fence carries a language/);
  });
});
