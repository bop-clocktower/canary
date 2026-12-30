// canary-test-reporter on a results file that ran nothing (#1934).
//
// A report of zero executed tests used to exit 0, the same as a green run. A
// results file with no test, or one whose every test was skipped, measured
// nothing, so the reporter abstains: it still writes the report, then exits 3
// (ADR 0009) with a line naming the denominator -- tests EXECUTED, not tests
// listed. The controls pin that a real pass still exits 0 and a real failure
// still exits 1.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/test-reporter/scripts/cli.mjs';
import { ReportData } from '../claude-code/test-reporter/scripts/parse.mjs';
import { main as failFastMain } from '../claude-code/fail-fast/scripts/cli.mjs';

const EXIT_ABSTAINED = 3;

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reporter-abstain-'));
  tmps.push(dir);
  return dir;
}

/** A results file whose one spec holds a test per given Playwright status. */
function resultsWith(dir: string, statuses: string[]): string {
  const tests = statuses.map((status) => ({
    title: `t-${status}`,
    status,
    results: [
      status === 'unexpected'
        ? { status: 'failed', duration: 5, error: { message: 'boom' } }
        : { status: status === 'skipped' ? 'skipped' : 'passed', duration: 5 },
    ],
  }));
  const data = {
    suites: tests.length
      ? [{ title: 'root', specs: [{ title: 'spec', tests }] }]
      : [],
  };
  const file = path.join(dir, 'results.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

/** Run the CLI with the JSON report written to a file; capture stderr. */
function runCli(statuses: string[]): {
  code: number;
  err: string;
  report: { summary: { total: number } };
} {
  const dir = tmpDir();
  const jsonOut = path.join(dir, 'report.json');
  const err: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  const code = main([
    '--results',
    resultsWith(dir, statuses),
    '--json-out',
    jsonOut,
  ]);
  const report = JSON.parse(fs.readFileSync(jsonOut, 'utf8'));
  return { code, err: err.join('\n'), report };
}

describe('canary-test-reporter abstains when no test executed (#1934)', () => {
  it('a results file with zero tests exits 3 and names the denominator', () => {
    const { code, err } = runCli([]);
    expect(code).toBe(EXIT_ABSTAINED);
    expect(err).toContain('0 of 0 tests executed');
    expect(err).toContain('Abstained');
  });

  it('a results file whose every test was skipped exits 3', () => {
    const { code, err } = runCli(['skipped']);
    expect(code).toBe(EXIT_ABSTAINED);
    expect(err).toContain('0 of 1 test executed');
    expect(err).toContain('every test in the results file was skipped');
  });

  it('still writes the report it was asked for when it abstains', () => {
    expect(runCli(['skipped']).report.summary.total).toBe(1);
  });

  it('control: one passing test still exits 0, with nothing on stderr', () => {
    const { code, err } = runCli(['expected']);
    expect(code).toBe(0);
    expect(err).toBe('');
  });

  it('control: one failing test still exits 1', () => {
    const { code, err } = runCli(['unexpected']);
    expect(code).toBe(1);
    expect(err).not.toContain('Abstained');
  });

  it('one executed test beside skipped ones is a pass, not an abstention', () => {
    expect(runCli(['skipped', 'expected']).code).toBe(0);
  });
});

/** Run the CLI over raw tests, writing both report formats. */
function runBoth(tests: object[]) {
  const dir = tmpDir();
  const results = path.join(dir, 'results.json');
  const suites = [{ title: 'root', specs: [{ title: 'spec', tests }] }];
  fs.writeFileSync(results, JSON.stringify({ suites }));
  const mdOut = path.join(dir, 'report.md');
  const jsonOut = path.join(dir, 'report.json');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const code = main([
    '--results',
    results,
    '--markdown-out',
    mdOut,
    '--json-out',
    jsonOut,
  ]);
  const failFastCode = failFastMain(['--results', results]);
  const md = fs.readFileSync(mdOut, 'utf8');
  const json = JSON.parse(fs.readFileSync(jsonOut, 'utf8'));
  return { code, failFastCode, md, json };
}

const withStatus = (...statuses: string[]) =>
  statuses.map((status) => ({ title: `t-${status}`, status, results: [] }));

describe('the reports carry the abstention themselves (#2074)', () => {
  it.each([
    ['skipped', 'every test in the results file was skipped'],
    ['unknown', 'every test in the results file has unknown status'],
  ])('an all-%s run says so in both formats', (status, why) => {
    const { code, md, json } = runBoth(withStatus(status, status));
    expect(code).toBe(EXIT_ABSTAINED);
    expect(md).toContain('\u{26A0} Abstained \u{2014} verified zero items');
    expect(md).toContain(`0 of 2 tests executed \u{2014} ${why}`);
    expect(json.summary.checked).toBe(0);
    expect(json.summary.abstained).toBe(true);
    expect(json.summary.abstention_reason).toContain(why);
  });

  it('an empty run says so in both formats', () => {
    const { md, json } = runBoth([]);
    expect(md).toContain('the results file lists no test');
    expect(json.summary.abstention_reason).toContain('lists no test');
  });

  it.each(['expected', 'unexpected'])(
    'control: a run with one %s test carries no abstention',
    (status) => {
      const { md, json } = runBoth(withStatus(status, 'skipped'));
      expect(md).not.toContain('Abstained');
      expect(json.summary.checked).toBe(1);
      expect(json.summary.abstained).toBe(false);
      expect(json.summary.abstention_reason).toBeNull();
    },
  );
});

describe('a test of unknown status did not execute (#2074)', () => {
  it('beside a pass, the pass decides and the unknown stays visible', () => {
    const { code, md, json } = runBoth(withStatus('unknown', 'expected'));
    expect(code).toBe(0);
    expect(json.summary).toMatchObject({ passed: 1, failed: 0, unknown: 1 });
    expect(json.results[0].status).toBe('unknown');
    expect(md).toContain('**1 unknown**');
    expect(md).toContain('## Unknown status (1)');
    expect(md).toContain('t-unknown');
    expect(md).toContain('| Unknown | 1 |');
  });

  it('beside a failure, the failure decides', () => {
    const { code, json } = runBoth(withStatus('unknown', 'unexpected'));
    expect(code).toBe(1);
    expect(json.summary).toMatchObject({ failed: 1, unknown: 1 });
  });

  it('a run with no unknown test does not mention unknown in Markdown', () => {
    expect(runBoth(withStatus('expected')).md.toLowerCase()).not.toContain(
      'unknown',
    );
  });

  it('ReportData without an unknown count has none', () => {
    const counts = { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 };
    const data = ReportData({ ...counts, duration_ms: 0, results: [] });
    expect(data.unknown).toBe(0);
  });

  it('an unknown test whose attempt failed is still a failure', () => {
    const results = [{ status: 'failed', error: { message: 'boom' } }];
    const { code, md, json } = runBoth([{ title: 'a', results }]);
    expect(code).toBe(1);
    expect(json.summary).toMatchObject({ failed: 1, unknown: 0 });
    expect(md).toContain('boom');
  });

  it.each([
    [['unknown'], 3],
    [['unknown', 'skipped'], 3],
    [['unknown', 'expected'], 0],
    [['unknown', 'unexpected'], 1],
  ])('fail-fast and the reporter agree on %j: exit %i', (statuses, exit) => {
    const { code, failFastCode } = runBoth(withStatus(...statuses));
    expect([code, failFastCode]).toEqual([exit, exit]);
  });
});
