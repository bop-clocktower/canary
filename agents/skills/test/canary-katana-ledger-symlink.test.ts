// katana's ledger write must not follow a symlink the repository planted
// (CWE-59, security-fleet audit pass 2, F3).
//
// The default ledger is `<repo>/.canary/quarantine.json`, a path the checked-out
// tree decides. A hostile branch that commits it as a symlink -- dangling, or to
// a JSON file elsewhere -- or commits `.canary` itself as a link, used to point
// katana's `writeFileSync` at any file the operator can write: a dangling link
// created a file outside the repo, a link to a JSON file rewrote it. katana now
// refuses, says why, exits non-zero, and writes nothing.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/katana/scripts/cli.mjs';
import * as ledger from '../claude-code/katana/scripts/ledger.mjs';

const tmps: string[] = [];
const mkTmp = (prefix: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmps.push(d);
  return d;
};
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

// One deleted pytest test: enough for a run to have a row to write.
const PY_REMOVAL = [
  'diff --git a/tests/test_cart.py b/tests/test_cart.py',
  '--- a/tests/test_cart.py',
  '+++ b/tests/test_cart.py',
  '@@ -1,3 +1,1 @@',
  '-def test_adds_item():',
  '-    assert True',
  '+',
  '',
].join('\n');

const UNLEDGERED_SKIP = [
  "import { it } from 'vitest';",
  "it.skip('parks the cart', () => {});",
  '',
].join('\n');

function run(argv: string[]) {
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  return { code: main(argv), err: err.join('\n') };
}

function scene() {
  const repo = mkTmp('katana-link-repo-');
  const outside = mkTmp('katana-link-outside-');
  const diff = path.join(mkTmp('katana-link-diff-'), 'change.diff');
  fs.writeFileSync(diff, PY_REMOVAL);
  return { repo, outside, diff };
}

const recordArgs = (repo: string, diff: string) => [
  '--repo',
  repo,
  '--diff-file',
  diff,
];

describe.skipIf(process.platform === 'win32')(
  'katana refuses a symlinked ledger path (CWE-59)',
  () => {
    it('a dangling ledger link creates nothing outside the repo', () => {
      const { repo, outside, diff } = scene();
      const target = path.join(outside, 'planted.json');
      fs.mkdirSync(path.join(repo, '.canary'));
      fs.symlinkSync(target, path.join(repo, '.canary', 'quarantine.json'));

      const r = run(recordArgs(repo, diff));

      expect(r.code).not.toBe(0);
      expect(r.err).toMatch(/symlink/);
      expect(fs.existsSync(target)).toBe(false);
    });

    it('a ledger linked to an existing JSON file leaves that file alone', () => {
      const { repo, outside, diff } = scene();
      const target = path.join(outside, 'settings.json');
      const before = '{"schema_version": 2, "entries": []}\n';
      fs.writeFileSync(target, before);
      fs.mkdirSync(path.join(repo, '.canary'));
      fs.symlinkSync(target, path.join(repo, '.canary', 'quarantine.json'));

      const r = run(recordArgs(repo, diff));

      expect(r.code).not.toBe(0);
      expect(r.err).toMatch(/symlink/);
      expect(fs.readFileSync(target, 'utf8')).toBe(before);
    });

    it('a symlinked .canary directory writes nothing into its target', () => {
      const { repo, outside, diff } = scene();
      fs.symlinkSync(outside, path.join(repo, '.canary'));

      const r = run(recordArgs(repo, diff));

      expect(r.code).not.toBe(0);
      expect(r.err).toMatch(/symlink/);
      expect(fs.readdirSync(outside)).toEqual([]);
    });

    it('--check --record through a symlinked .canary abstains and writes nothing', () => {
      const { repo, outside } = scene();
      fs.mkdirSync(path.join(repo, 'tests'));
      fs.writeFileSync(
        path.join(repo, 'tests', 'cart.test.ts'),
        UNLEDGERED_SKIP,
      );
      fs.symlinkSync(outside, path.join(repo, '.canary'));

      const r = run(['--check', '--record', '--repo', repo]);

      expect(r.code).toBe(3);
      expect(r.err).toMatch(/symlink/);
      expect(fs.readdirSync(outside)).toEqual([]);
    });

    it('an explicit --ledger inside the repo is held to the same rule', () => {
      const { repo, outside, diff } = scene();
      const target = path.join(outside, 'planted.json');
      fs.symlinkSync(target, path.join(repo, 'ledger.json'));

      const r = run([
        ...recordArgs(repo, diff),
        '--ledger',
        path.join(repo, 'ledger.json'),
      ]);

      expect(r.code).not.toBe(0);
      expect(fs.existsSync(target)).toBe(false);
    });

    it('appendEntries itself never writes through a final-component link', () => {
      const dir = mkTmp('katana-link-lib-');
      const target = path.join(dir, 'elsewhere.json');
      const link = path.join(dir, 'quarantine.json');
      fs.symlinkSync(target, link);

      expect(() =>
        ledger.appendEntries(link, [
          { test: 't', file: 'tests/t.py', kind: 'deleted' },
        ]),
      ).toThrow(/symlink/);
      expect(fs.existsSync(target)).toBe(false);
    });

    it('control: a plain .canary directory is still written', () => {
      const { repo, diff } = scene();

      const r = run(recordArgs(repo, diff));

      expect(r.code).toBe(0);
      const doc = JSON.parse(
        fs.readFileSync(path.join(repo, '.canary', 'quarantine.json'), 'utf8'),
      );
      expect(doc.entries.map((e: { test: string }) => e.test)).toEqual([
        'test_adds_item',
      ]);
    });
  },
);
