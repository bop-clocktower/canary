/**
 * canary-setup-harness tells an adopter which files to copy for the leak gate.
 * That list must be the gate's real import closure (#2046).
 *
 * It said "copy `scripts/check_removed_symbols.mjs`" long after the script
 * began importing other modules, so a copy made by the instructions failed on
 * its first run with `ERR_MODULE_NOT_FOUND`. Nothing compared the prose with
 * the code. This test does: the next import the gate gains turns CI red here
 * instead of leaving the doc a file short.
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import {
  GATE_ENTRY,
  importClosure,
  leakGateFiles,
} from './leak-gate-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL = 'agents/skills/claude-code/setup-harness/SKILL.md';

/** The marker that opens the copy list's fenced block in SKILL.md. */
const MARKER =
  '<!-- leak-gate-copy-list: ts/test/leak-gate-copy-list.test.ts -->';

/** The same, for the scripts `harness-security.yml` runs (#1567). */
const SECURITY_MARKER =
  '<!-- security-copy-list: ts/test/leak-gate-copy-list.test.ts -->';

/** The `.mjs` paths in the fenced block that follows `marker`. */
function documentedFiles(marker = MARKER): string[] {
  const text = readFileSync(join(REPO_ROOT, SKILL), 'utf8');
  const at = text.indexOf(marker);
  if (at < 0) return [];
  const block = /```[a-z]*\n([\s\S]*?)```/.exec(text.slice(at));
  if (!block) return [];
  return [...block[1]!.matchAll(/[\w./-]+\.mjs/g)].map((m) => m[0]).sort();
}

describe('leak-gate copy list (#2046)', () => {
  it('the computed closure is more than the entry point', () => {
    // Denominator: a walker that found nothing would make the doc check
    // below pass against a one-line list, the exact state the bug was in.
    const files = leakGateFiles();
    expect(files).toContain(GATE_ENTRY);
    expect(files.length).toBeGreaterThan(1);
  });

  it('SKILL.md lists exactly the files the gate imports', () => {
    expect(documentedFiles()).toEqual(leakGateFiles());
  });
});

describe('harness-security.yml copy list (#1567)', () => {
  it('SKILL.md lists every script the workflow runs, and their imports', () => {
    const workflow = readFileSync(
      join(REPO_ROOT, '.github/workflows/harness-security.yml'),
      'utf8',
    );
    const entries = new Set(
      [...workflow.matchAll(/\bnode (scripts\/[\w./-]+\.mjs)/g)].map(
        (m) => m[1]!,
      ),
    );
    expect(entries).toContain('scripts/supply_chain_audit.mjs');
    const files = [...entries].flatMap((e) => importClosure(e, REPO_ROOT));
    expect(documentedFiles(SECURITY_MARKER)).toEqual(
      [...new Set(files)].sort(),
    );
  });
});

describe('importClosure', () => {
  const root = mkdtempSync(join(tmpdir(), 'canary-closure-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  function put(rel: string, body: string): void {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }

  it('follows multi-line, side-effect, re-export and dynamic imports transitively', () => {
    put(
      'bin/entry.mjs',
      [
        "import { a } from 'node:fs';",
        "import {\n  b,\n} from '../lib/b.mjs';",
        "import '../lib/side.mjs';",
        "const c = await import('../lib/c.mjs');",
      ].join('\n'),
    );
    put('lib/b.mjs', "export { d } from './deep/d.mjs';");
    put('lib/side.mjs', '');
    put('lib/c.mjs', "import { b } from './b.mjs';");
    put('lib/deep/d.mjs', 'export const d = 1;');
    expect(importClosure('bin/entry.mjs', root)).toEqual([
      'bin/entry.mjs',
      'lib/b.mjs',
      'lib/c.mjs',
      'lib/deep/d.mjs',
      'lib/side.mjs',
    ]);
  });

  it('throws on an import that resolves to no file instead of dropping it', () => {
    put('bin/broken.mjs', "import { x } from '../lib/missing.mjs';");
    expect(() => importClosure('bin/broken.mjs', root)).toThrow(
      /lib\/missing\.mjs/,
    );
  });
});
