// canary-fail-fast on a results file that ran nothing (#1934).
//
// "0 failing tests" out of zero executed tests is not a pass: nothing was
// checked. A results file with no test, or one whose every test was skipped,
// is an abstention, so the digest exits 3 (ADR 0009) and names the denominator
// that collapsed -- tests EXECUTED, not tests listed. The controls pin that a
// real pass still exits 0 and a real failure still exits 1.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parseRun } from '../claude-code/fail-fast/scripts/parse.mjs';
import { buildDigest } from '../claude-code/fail-fast/scripts/digest.mjs';
import { main } from '../claude-code/fail-fast/scripts/cli.mjs';

const EXIT_ABSTAINED = 3;

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** A results file whose one spec holds a test per given Playwright status. */
function resultsWith(statuses: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failfast-abstain-'));
  tmps.push(dir);
  const tests = statuses.map((status) => ({
    title: `t-${status}`,
    status,
    results: [
      status === 'unexpected'
        ? { status: 'failed', error: { message: 'boom' } }
        : { status: status === 'skipped' ? 'skipped' : 'passed' },
    ],
  }));
  return writeResults(dir, tests);
}

/** A results file whose one spec holds exactly these raw tests. */
function writeResults(dir: string, tests: object[]): string {
  const data = {
    suites: tests.length
      ? [{ title: 'root', specs: [{ title: 'spec', tests }] }]
      : [],
  };
  const file = path.join(dir, 'results.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

function runCli(file: string): { code: number; out: string } {
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    lines.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    lines.push(String(s));
  });
  const code = main(['--results', file]);
  return { code, out: lines.join('\n') };
}

describe('canary-fail-fast abstains when no test executed (#1934)', () => {
  it('a results file with zero tests exits 3 and names the denominator', () => {
    const { code, out } = runCli(resultsWith([]));
    expect(code).toBe(EXIT_ABSTAINED);
    expect(out).toContain('0 of 0 tests executed');
    expect(out).toContain('Abstained');
    expect(out).not.toContain('0 failing tests');
  });

  it('a results file whose every test was skipped exits 3', () => {
    const { code, out } = runCli(resultsWith(['skipped']));
    expect(code).toBe(EXIT_ABSTAINED);
    expect(out).toContain('0 of 1 test executed');
    expect(out).toContain('every test in the results file was skipped.');
    expect(out).not.toContain('0 failing tests');
  });

  it('control: one passing test still exits 0', () => {
    const { code, out } = runCli(resultsWith(['expected']));
    expect(code).toBe(0);
    expect(out).toContain('0 failing tests');
  });

  it('control: one failing test still exits 1', () => {
    const { code, out } = runCli(resultsWith(['unexpected']));
    expect(code).toBe(1);
    expect(out).toContain('1 failing test');
  });

  it('one executed test beside skipped ones is a pass, not an abstention', () => {
    expect(runCli(resultsWith(['skipped', 'expected'])).code).toBe(0);
  });
});

describe('canary-fail-fast on a test of unknown status (#2074)', () => {
  it('abstains when every test is unknown, and says why', () => {
    const { code, out } = runCli(resultsWith(['unknown', 'unknown']));
    expect(code).toBe(EXIT_ABSTAINED);
    expect(out).toContain('0 of 2 tests executed');
    expect(out).toContain('every test in the results file has unknown status');
    expect(out).not.toContain('0 failing tests');
  });

  it('abstains on unknown beside skipped, naming both causes', () => {
    const { code, out } = runCli(resultsWith(['unknown', 'skipped']));
    expect(code).toBe(EXIT_ABSTAINED);
    expect(out).toContain('was skipped or has unknown status');
  });

  it('unknown beside a pass is a pass that names what it left out', () => {
    const { code, out } = runCli(resultsWith(['unknown', 'expected']));
    expect(code).toBe(0);
    expect(out).toContain('0 failing tests. 1 test of unknown status');
  });

  it('unknown beside a failure is that one failure', () => {
    const { code, out } = runCli(resultsWith(['unknown', 'unexpected']));
    expect(code).toBe(1);
    expect(out).toContain('1 failing test ');
    expect(out).toContain('t-unexpected');
    expect(out).not.toContain('t-unknown');
  });

  it('a missing or null status is unknown', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failfast-abstain-'));
    tmps.push(dir);
    const tests = [{ title: 'a' }, { title: 'b', status: null }];
    expect(runCli(writeResults(dir, tests)).code).toBe(EXIT_ABSTAINED);
  });

  it('an unknown test whose attempt failed is a failure, not a blank', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failfast-abstain-'));
    tmps.push(dir);
    for (const attempt of [
      { status: 'timedOut', error: { message: 'boom' } },
      { status: 'failed', error: { message: 'boom' } },
      { error: { message: 'boom' } },
      { errors: [{ message: 'boom' }] },
    ]) {
      const tests = [{ title: 'a', results: [attempt] }];
      const { code, out } = runCli(writeResults(dir, tests));
      expect(code).toBe(1);
      expect(out).toContain('boom');
    }
  });

  it('control: a pass with nothing left out says only that', () => {
    expect(runCli(resultsWith(['expected'])).out).toBe(
      '\u2705 0 failing tests.',
    );
  });

  it('an unknown test with malformed attempts still abstains', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failfast-abstain-'));
    tmps.push(dir);
    const file = writeResults(dir, [{ title: 'a', results: 'none' }]);
    expect(runCli(file).code).toBe(EXIT_ABSTAINED);
  });

  it('an unknown test whose attempt was interrupted did not execute', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failfast-abstain-'));
    tmps.push(dir);
    const results = [{ status: 'interrupted', error: { message: 'stopped' } }];
    const file = writeResults(dir, [{ title: 'a', results }]);
    expect(runCli(file).code).toBe(EXIT_ABSTAINED);
  });
});

describe('parseRun counts the denominator', () => {
  it('counts listed and executed tests alongside the failures', () => {
    const run = parseRun(resultsWith(['skipped', 'expected', 'unexpected']));
    expect(run.total).toBe(3);
    expect(run.executed).toBe(2);
    expect(run.failures.map((f: { title: string }) => f.title)).toEqual([
      'root > spec > t-unexpected',
    ]);
  });
});

describe('buildDigest on a collapsed denominator', () => {
  it('abstains with no annotations when nothing executed', () => {
    const d = buildDigest([], { total: 2, executed: 0 });
    expect(d.exitCode).toBe(EXIT_ABSTAINED);
    expect(d.annotations).toEqual([]);
    expect(d.text).toContain('0 of 2 tests executed');
  });

  it('with no counts, an empty failure list is an abstention, not a pass', () => {
    expect(buildDigest([]).exitCode).toBe(EXIT_ABSTAINED);
  });
});
