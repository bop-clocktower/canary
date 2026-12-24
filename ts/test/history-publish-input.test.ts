/**
 * #2084: what `history push` and `history migrate` do with a file they cannot
 * read. A missing file exited 1 (a finding) instead of 2 (bad input), one bad
 * line made `push` print a raw SyntaxError stack, and `migrate` dropped corrupt
 * lines without counting them.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

let tmp: string;
beforeEach(() => {
  tmp = mkTmp();
});
afterEach(() => {
  rmTmp(tmp);
});

const run = (id: string, over = {}) =>
  JSON.stringify({ run_id: id, suite: 's', tests: [], ...over });
const v1 = (commit: string, over = {}) =>
  JSON.stringify({
    commit_short: commit,
    run: { total: 1, passed: 1 },
    ...over,
  });

function file(...lines: string[]): string {
  const path = join(tmp, 'in.jsonl');
  writeFileSync(path, lines.join('\n') + '\n');
  return path;
}
const push = (path: string) =>
  invokeCanary(
    ['history', 'push', path, '--dry-run', '--db-url', 'postgres://x'],
    { cwd: tmp },
  );
const migrate = (path: string) =>
  invokeCanary(
    ['history', 'migrate', path, '--suite', 'api', '--repo', 'o/r'],
    { cwd: tmp },
  );

/** Lines that are not a run record: bad JSON, bad shape, and bad field types. */
const CORRUPT = ['{oops', 'null', '5', '"x"', '[]', '{"timestamp":5}'];

describe.each([
  ['push', push],
  ['migrate', migrate],
])('history %s: a file that cannot be read', (_, cmd) => {
  it('exits 2 when it is missing', async () => {
    const res = await cmd(join(tmp, 'nope.jsonl'));
    expect(res.code).toBe(2);
    expect(res.stdout).toContain('Not found:');
  });

  it('exits 2, naming it, when it is a directory', async () => {
    mkdirSync(join(tmp, 'dir'));
    const res = await cmd(join(tmp, 'dir'));
    expect(res.code).toBe(2);
    expect(res.stdout).toContain('Could not be read:');
    expect(res.stdout).toContain('EISDIR');
  });
});

describe('history push: corrupt lines', () => {
  it.each([...CORRUPT, '{"tests":{}}', '{"tests":[null]}'])(
    'refuses %s without a stack, and pushes nothing',
    async (bad) => {
      // Last or not: an older run must never go out as the latest one.
      for (const lines of [
        [run('r1'), bad],
        [bad, run('r1')],
      ]) {
        const res = await push(file(...lines));
        expect(res.code).toBe(2);
        expect(res.stdout).toContain('has 1 corrupt line(s)');
        expect(res.stdout).toContain(`first at line ${lines.indexOf(bad) + 1}`);
        expect(res.stdout).toContain('Nothing was pushed');
        expect(res.stdout).not.toContain('would push');
      }
    },
  );

  it('still pushes the last run of a clean file', async () => {
    const res = await push(file(run('r1'), '', run('r2', { tests: null })));
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('would push run r2 (0 tests)');
  });
});

describe('history migrate: corrupt lines', () => {
  it('counts them, and says they are corrupt', async () => {
    const res = await migrate(
      file(v1('aaa'), ...CORRUPT, v1('aaa'), v1('bbb')),
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toContain(
      'Migrated 2 runs, skipped 7, 6 of them corrupt',
    );
    const store = join(tmp, 'test-results', 'reports', 'history-v2.jsonl');
    expect(readFileSync(store, 'utf-8').trim().split('\n')).toHaveLength(2);
  });

  it('counts them when nothing could be migrated', async () => {
    const res = await migrate(file('{oops'));
    expect(res.stdout).toContain('(skipped 1, 1 of them corrupt)');
    expect(existsSync(join(tmp, 'test-results'))).toBe(false);
  });

  it('prints the old line for a clean file', async () => {
    const res = await migrate(file(v1('aaa', { timestamp: null })));
    expect(res.stdout.trim()).toBe('Migrated 1 runs, skipped 0');
  });
});
