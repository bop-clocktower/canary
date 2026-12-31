// What `canary check` reads from katana (proof-first slice 3): a scan that
// leaves out ignored folders and other checkouts, and for each deleted test
// whether the ledger already has it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const LEDGER = '.canary/quarantine.json';
const SKIP = "it.skip('parked', () => {});\n";

function repoWith(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-for-check-'));
  tmps.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

function run(dir: string, ...args: string[]) {
  const out = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const code = main(['--repo', dir, ...args]);
  return { code, out: out.mock.calls.flat().join('\n') };
}
const json = (dir: string, ...args: string[]) =>
  JSON.parse(run(dir, '--json', ...args).out);

describe('katana --check reads only this checkout', () => {
  it('leaves out a folder git ignores', () => {
    const dir = repoWith({
      '.gitignore': 'scratch/\n',
      'tests/a.test.ts': "it('a', () => {});\n",
      'scratch/copy.test.ts': SKIP,
    });
    spawnSync('git', ['init', '-q', dir]);
    const doc = json(dir, '--check');
    expect([doc.checked, doc.skips]).toEqual([1, 0]);
  });

  it('leaves out a nested checkout, and names it', () => {
    const dir = repoWith({
      'tests/a.test.ts': "it('a', () => {});\n",
      'vendored/.git': 'gitdir: elsewhere\n',
      'vendored/b.test.ts': SKIP,
      'vendored/deferred/c.test.ts': SKIP,
    });
    const doc = json(dir, '--check');
    expect([doc.checked, doc.skips]).toEqual([1, 0]);
    expect(doc.nested_repos).toEqual(['vendored']);
    expect(run(dir, '--check').out).toContain('vendored');
  });

  it('names no nested checkout outside the paths it was given', () => {
    const dir = repoWith({
      'tests/a.test.ts': "it('a', () => {});\n",
      'vendored/.git': 'gitdir: elsewhere\n',
    });
    expect(json(dir, '--check', 'tests').nested_repos).toEqual([]);
  });
});

describe('katana diff mode says which deletions the ledger has', () => {
  const DIFF = `diff --git a/tests/a.test.ts b/tests/a.test.ts
--- a/tests/a.test.ts
+++ b/tests/a.test.ts
@@ -1,2 +1,1 @@
 it('kept', () => {});
-it('gone', () => {});
`;
  const row = (over: object) => ({
    test: 'gone',
    file: 'tests/a.test.ts',
    kind: 'removed',
    ...over,
  });
  const ledgered = (ledger: string | null, ...args: string[]) => {
    const dir = repoWith({
      'tests/a.test.ts': "it('kept', () => {});\n",
      'change.diff': DIFF,
      ...(ledger === null ? {} : { [LEDGER]: ledger }),
    });
    const diff = ['--diff-file', path.join(dir, 'change.diff')];
    const [entry] = json(dir, ...diff, ...args).captured;
    expect(entry.name).toBe('gone');
    return entry.ledgered;
  };
  const holding = (over: object) => JSON.stringify({ entries: [row(over)] });

  it.each([
    ['there is no ledger', null, false],
    ['a row says it was removed', holding({}), true],
    ['the row is for another file', holding({ file: 'tests/b.ts' }), false],
    ['the row is for another test', holding({ test: 'other' }), false],
    ['the row is an unexplained skip', holding({ kind: 'skipped' }), false],
    // katana adds no `removed` row beside one that states a cause.
    [
      'the row is a skip with a cause',
      holding({ kind: 'skipped', cause: 'obsolete' }),
      true,
    ],
  ])('when %s', (_when, ledger, expected) => {
    expect(ledgered(ledger, '--no-write')).toBe(expected);
  });

  it('gives no answer from a ledger it cannot read', () => {
    expect(ledgered('{', '--no-write')).toBeUndefined();
  });

  it('answers for the ledger as it was before this run wrote to it', () => {
    expect(ledgered(null)).toBe(false);
  });
});
