import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRuns, type RunResult } from '../src/coverage-map/inputs/runs.js';
import {
  DEFAULT_HISTORY,
  collectResults,
} from '../src/coverage-map/results/collect.js';
import { readHistory } from '../src/coverage-map/results/history.js';
import { readReportFile } from '../src/coverage-map/results/reports.js';
import {
  fromRunResults,
  outcomeOf,
  type ResultRow,
} from '../src/coverage-map/results/rows.js';
import { NdjsonHistoryStore } from '../src/history/ndjson-store.js';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cm-results-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, body: string): string {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, body);
  return p;
}

describe('result rows (wildcat D3)', () => {
  it.each([
    ['passed', 'pass'],
    ['flaky', 'pass'],
    ['failed', 'fail'],
    ['timed_out', 'fail'],
    ['interrupted', 'fail'],
    ['blocked', 'blocked'],
    ['skipped', 'skipped'],
    ['pending', 'skipped'],
    ['constructor', 'skipped'],
    [undefined, 'skipped'],
  ] as const)('status %s reads %s', (status, outcome) => {
    expect(outcomeOf(status)).toBe(outcome);
  });

  it('carries a --runs result status and its run start (P2)', () => {
    write(
      's.json',
      JSON.stringify({
        contract: 'canary.run/1',
        run: { started_at: '2026-12-20T10:00:00Z' },
        results: [
          { title: 'a', file: 'e2e/a.spec.ts', status: 'failed' },
          { title: 'b', file: 'e2e/b.spec.ts' },
        ],
      }),
    );
    const { results } = readRuns(dir, ['s.json']);
    expect(results[0]).toEqual({
      file: 'e2e/a.spec.ts',
      title: 'a',
      features: null,
      level: null,
      status: 'failed',
      at: '2026-12-20T10:00:00Z',
    });
    expect(fromRunResults(results)).toEqual<ResultRow[]>([
      { file: 'e2e/a.spec.ts', outcome: 'fail', at: '2026-12-20T10:00:00Z' },
      {
        file: 'e2e/b.spec.ts',
        outcome: 'skipped',
        at: '2026-12-20T10:00:00Z',
      },
    ]);
  });
});

/** A Vitest JSON report with one passing and one failing test in src/a.test.ts. */
const vitest = (file: string): string =>
  JSON.stringify({
    numTotalTests: 2,
    startTime: Date.parse('2026-12-20T10:00:00Z'),
    testResults: [
      {
        name: file,
        assertionResults: [
          {
            fullName: 'a passes',
            title: 'a passes',
            status: 'passed',
            duration: 1,
          },
          {
            fullName: 'a fails',
            title: 'a fails',
            status: 'failed',
            duration: 1,
            failureMessages: ['expected 1 to be 2'],
          },
        ],
      },
    ],
  });

describe('readReportFile', () => {
  it('reads a Vitest report, keyed repo-relative and dated by its start', () => {
    const test = write('src/a.test.ts', '');
    const p = write('vitest.json', vitest(test));
    const r = readReportFile(p, dir);
    expect(r.source).toEqual({
      path: p,
      kind: 'report',
      named: true,
      rows: 2,
      unjoinable: 0,
      undated: 0,
      error: null,
    });
    expect(r.rows).toEqual([
      {
        file: 'src/a.test.ts',
        outcome: 'pass',
        at: '2026-12-20T10:00:00.000+00:00',
      },
      {
        file: 'src/a.test.ts',
        outcome: 'fail',
        at: '2026-12-20T10:00:00.000+00:00',
      },
    ]);
  });

  it('dates an undated JUnit report null, never by its file mtime, and counts it', () => {
    write('src/b.test.ts', '');
    const p = write(
      'junit.xml',
      '<testsuites><testsuite name="acme" tests="1"><testcase classname="b" name="adds points" file="src/b.test.ts"/></testsuite></testsuites>',
    );
    const r = readReportFile(p, dir);
    expect(r.rows).toEqual([
      { file: 'src/b.test.ts', outcome: 'pass', at: null },
    ]);
    expect(r.source.undated).toBe(1);
  });

  it('counts a row whose path cannot be made relative as unjoinable', () => {
    const p = write('vitest.json', vitest('/elsewhere/src/a.test.ts'));
    expect(readReportFile(p, dir).source.unjoinable).toBe(2);
  });

  it('drops a row it cannot key, so its raw path credits no same-named file', () => {
    write('login.spec.ts', '');
    // No config rootDir: the path's base is unknown, so it cannot be keyed.
    const spec = { title: 'logs in', file: 'login.spec.ts' };
    const test = { status: 'expected', results: [{ status: 'passed' }] };
    const pw = { suites: [{ ...spec, specs: [{ ...spec, tests: [test] }] }] };
    const r = readReportFile(write('pw.json', JSON.stringify(pw)), dir);
    expect(r.rows).toEqual([]);
    expect([r.source.rows, r.source.unjoinable]).toEqual([1, 1]);
  });

  it('keeps a report it cannot read, with the reason, and no rows', () => {
    const p = write('other.json', '{"hello": 1}');
    const r = readReportFile(p, dir);
    expect(r.rows).toEqual([]);
    expect(r.source.error).toBe('not a Vitest, Playwright or JUnit report');
    expect(
      readReportFile(write('bad.json', '{'), dir).source.error,
    ).not.toBeNull();
  });
});

describe('readHistory', () => {
  it('reads one row per recorded test, dated by its run', () => {
    const path = join(dir, 'history-v2.jsonl');
    const ids = { run_id: 'r1', suite: 'unit', repo: 'acme/app' };
    new NdjsonHistoryStore(path).pushRun(
      {
        ...ids,
        branch: 'main',
        commit_sha: 'abc1234',
        timestamp: '2026-12-19T08:00:00+00:00',
        total: 2,
        passed: 1,
        failed: 1,
        flaky: 0,
        skipped: 0,
      },
      [
        {
          ...ids,
          test_name: 'adds',
          test_file: 'src/a.test.ts',
          status: 'passed',
        },
        {
          ...ids,
          test_name: 'rounds',
          test_file: 'src/a.test.ts',
          status: 'failed',
        },
      ],
    );
    const h = readHistory(path, true);
    expect(h.source).toEqual({
      path,
      kind: 'history',
      named: true,
      rows: 2,
      unjoinable: 0,
      undated: 0,
      error: null,
    });
    expect(h.rows.map((r) => [r.file, r.outcome])).toEqual([
      ['src/a.test.ts', 'pass'],
      ['src/a.test.ts', 'fail'],
    ]);
    expect(h.rows[0]?.at).toMatch(/^2026-12-19T08:00:00/);
  });

  it('rebases rows from the git top-level to the root, counting the rest unjoinable', () => {
    const path = join(dir, 'history-v2.jsonl');
    const ids = { run_id: 'r1', suite: 'unit', repo: 'acme/app' };
    const run = {
      ...ids,
      branch: 'main',
      commit_sha: 'abc1234',
      timestamp: '2026-12-19T08:00:00+00:00',
      total: 2,
      passed: 2,
      failed: 0,
      flaky: 0,
      skipped: 0,
    };
    const files = ['apps/web/src/a.test.ts', 'src/a.test.ts'];
    new NdjsonHistoryStore(path).pushRun(
      run,
      files.map((f) => ({
        ...ids,
        test_name: f,
        test_file: f,
        status: 'passed',
      })),
    );
    const h = readHistory(path, true, 'apps/web/');
    expect(h.rows.map((r) => r.file)).toEqual(['src/a.test.ts']);
    expect([h.source.rows, h.source.unjoinable]).toEqual([2, 1]);
  });

  it('keeps a store it cannot read, with the reason, and no rows', () => {
    const h = readHistory(write('history-v2.jsonl', '{not json}\n'), false);
    expect(h.rows).toEqual([]);
    expect(h.source.error).not.toBeNull();
    expect(h.source.named).toBe(false);
  });
});

describe('collectResults', () => {
  it('collects --runs rows, report files and the default store, counting each', () => {
    const report = write('vitest.json', vitest(write('src/a.test.ts', '')));
    const runs: RunResult[] = [
      {
        file: 'e2e/a.spec.ts',
        title: 't',
        features: null,
        level: null,
        status: 'passed',
        at: '2026-12-01T00:00:00Z',
      },
    ];
    const r = collectResults({
      root: dir,
      cwd: dir,
      results: [report],
      history: { path: join(dir, DEFAULT_HISTORY), named: false, prefix: '' },
      runs,
    });
    expect(r.fromRuns).toBe(1);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toEqual({
      file: 'e2e/a.spec.ts',
      outcome: 'pass',
      at: '2026-12-01T00:00:00Z',
    });
    expect(r.sources.map((s) => [s.kind, s.rows, s.error])).toEqual([
      ['report', 2, null],
    ]);
    expect(r.defaultHistory).toBe('absent');
  });

  it('keeps a named source it cannot read, with its error (criterion 6)', () => {
    const missing = join(dir, 'missing.json');
    const store = join(dir, 'h.jsonl');
    const r = collectResults({
      root: dir,
      cwd: dir,
      results: [missing],
      history: { path: store, named: true, prefix: '' },
      runs: [],
    });
    expect(r.sources).toEqual([
      {
        path: 'missing.json',
        kind: 'report',
        named: true,
        rows: 0,
        unjoinable: 0,
        undated: 0,
        error: 'not found',
      },
      {
        path: 'h.jsonl',
        kind: 'history',
        named: true,
        rows: 0,
        unjoinable: 0,
        undated: 0,
        error: 'not found',
      },
    ]);
    expect(r.defaultHistory).toBe('replaced');
  });

  it('names a source outside the root from the working directory, in its error too', () => {
    const bad = write('ci/reports/bad.json', '{');
    const r = collectResults({
      root: join(dir, 'app'),
      cwd: join(dir, 'ci'),
      results: [bad],
      history: { path: join(dir, 'none.jsonl'), named: false, prefix: '' },
      runs: [],
    });
    const [s] = r.sources;
    expect(s?.path).toBe('reports/bad.json');
    expect(s?.error).toContain('reports/bad.json');
    expect(s?.error).not.toContain(dir);
  });

  it('reads the default store when it exists', () => {
    write(DEFAULT_HISTORY, '');
    const r = collectResults({
      root: dir,
      cwd: dir,
      results: [],
      history: { path: join(dir, DEFAULT_HISTORY), named: false, prefix: '' },
      runs: [],
    });
    expect(r.defaultHistory).toBe('read');
    expect(r.sources.map((s) => [s.kind, s.named, s.rows])).toEqual([
      ['history', false, 0],
    ]);
  });
});
