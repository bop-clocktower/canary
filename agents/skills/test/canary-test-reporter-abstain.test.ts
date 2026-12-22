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

import { main } from '../claude-code/canary-test-reporter/scripts/cli.mjs';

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
