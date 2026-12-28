// #2120 review: git quotes a path with a non-ASCII byte (`"a/t\\303\\266.ts"`).
// Read as it stands, `test_ö.py"` is no test file and `"a/src` no directory,
// so its deletions went unseen or were filed under a path nobody can open.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';

const PY = 'pkg/test_ö.py';
const TS = 'src/pay/ö.test.ts';
const AREA = 'src/pay/gatekeeper.ts';
const NOW = { now: () => new Date('2026-07-21T00:00:00Z') };

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** A repo where `file` went from `before` to `after` (null: deleted). */
function change(file: string, before: string, after: string | null) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-quoted-'));
  tmps.push(tmp);
  const git = (...args: string[]) => {
    const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
    const r = spawnSync('git', [...id, ...args], {
      cwd: tmp,
      encoding: 'utf8',
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  const abs = path.join(tmp, file);
  git('init', '-q', '-b', 'main');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, before);
  git('add', '-A');
  git('commit', '-qm', 'chore: start');
  git('checkout', '-qb', 'topic');
  if (after === null) fs.rmSync(abs);
  else fs.writeFileSync(abs, after);
  git('add', '-A');
  git('commit', '-qm', 'test: change');
  expect(git('diff', 'main', 'HEAD')).toContain('\\303\\266');
  const map = path.join(tmp, '.git', 'areas.json');
  const areas = [{ path: AREA, risk_score: 0.9 }];
  const generated = '2026-07-20T00:00:00Z';
  fs.writeFileSync(map, JSON.stringify({ generated, areas }));
  const ledger = path.join(tmp, '.canary', 'quarantine.json');
  const rows = () => JSON.parse(fs.readFileSync(ledger, 'utf8')).entries;
  return { tmp, map, ledger, rows };
}

function run(...args: string[]) {
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s) => void out.push(String(s)));
  const code = main([...args, '--json'], NOW);
  vi.restoreAllMocks();
  return { code, ...JSON.parse(out.join('\n')) };
}
const strict = (c: { tmp: string; map: string }) =>
  run('--repo', c.tmp, '--strict', '--critical-areas', c.map);

const def = (name: string) => `def ${name}():\n    pass\n\n`;
const js = (...lines: string[]) =>
  ["import { g } from './gatekeeper';", ...lines, ''].join('\n');

describe('a test file whose path git quotes', () => {
  it('deleted, or one test deleted from it', () => {
    const both = def('test_a') + def('test_b');
    const gone = strict(change(PY, both, null));
    expect(gone.captured).toMatchObject([
      { name: 'test_a', file: PY, kind: 'removed' },
      { name: 'test_b', file: PY, kind: 'removed' },
    ]);
    const one = strict(change(PY, both, def('test_a')));
    expect(one.captured).toMatchObject([{ name: 'test_b', file: PY }]);
  });

  it('its area still alarms, and the row has its real path and author', () => {
    const c = change(TS, js("it('opens', () => {});"), null);
    const got = strict(c);
    expect(got.code).toBe(1);
    expect(got.findings).toMatchObject([{ file: TS, area: AREA }]);
    expect(c.rows()).toMatchObject([
      { test: 'opens', file: TS, author: 'Ada', reason: 'test: change' },
    ]);
  });

  it('a skip is recorded so that --check finds its row', () => {
    const on = js("it('opens', () => {});");
    const c = change(TS, on, on.replace('it(', 'it.skip('));
    expect(strict(c).captured).toMatchObject([{ file: TS, kind: 'skipped' }]);
    expect(run('--repo', c.tmp, '--check')).toMatchObject({
      code: 0,
      skips: 1,
      ledgered: 1,
    });
  });

  it('a row under the mangled name stays, beside one right row', () => {
    const c = change(TS, js("it('opens', () => {});"), null);
    const mangled = {
      test: 'opens',
      file: '"a/src/pay/\\303\\266.test.ts"',
      kind: 'removed',
      author: 'unknown',
    };
    fs.mkdirSync(path.dirname(c.ledger), { recursive: true });
    const doc = { schema_version: 2, entries: [mangled] };
    fs.writeFileSync(c.ledger, JSON.stringify(doc));
    strict(c);
    strict(c);
    expect(c.rows()).toMatchObject([mangled, { test: 'opens', file: TS }]);
  });
});
