/**
 * canary-shadow regressions (#479).
 *
 * shadow shipped before the family had a shared CLI contract and quietly
 * diverged from all of it. Two of those divergences were not cosmetic:
 *
 *   - `accept` was read off a plain object parsed from JSON, so a case labelled
 *     `toString` resolved to Object.prototype.toString and was reported
 *     `accept` instead of DIVERGE -- a parity tool suppressing a parity
 *     failure.
 *   - `main()` called process.exit() directly and was never exported, so
 *     nothing could test it.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect, vi, afterEach } from 'vitest';

import { main } from '../claude-code/canary-shadow/scripts/cli.mjs';

const tmps: string[] = [];
function tmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-shadow-'));
  tmps.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** A cases file whose single case genuinely diverges (different exit codes). */
function casesFile(label: string, accept: Record<string, string> = {}): string {
  const dir = tmp();
  const file = path.join(dir, 'cases.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      baseline: ['node', '-e', 'process.stdout.write("A"); process.exit(0)'],
      candidate: ['node', '-e', 'process.stdout.write("B"); process.exit(1)'],
      accept,
      cases: [{ label, argv: [] }],
    }),
  );
  return file;
}

function run(argv: string[]): { code: number; stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: any) => {
    out.push(String(chunk));
    return true;
  });
  vi.spyOn(console, 'log').mockImplementation(
    (...a: unknown[]) => void out.push(a.join(' ')),
  );
  vi.spyOn(console, 'error').mockImplementation(
    (...a: unknown[]) => void err.push(a.join(' ')),
  );
  const code = main(argv);
  vi.restoreAllMocks();
  return { code, stdout: out.join(''), stderr: err.join('\n') };
}

/** A cases file holding exactly `body` (no defaults filled in). */
function rawCasesFile(body: Record<string, unknown>): string {
  const file = path.join(tmp(), 'cases.json');
  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

const AGREEING = {
  baseline: ['node', '-e', 'process.stdout.write("same")'],
  candidate: ['node', '-e', 'process.stdout.write("same")'],
};

describe('accept map', () => {
  it('reports a genuinely diverging case as DIVERGE', () => {
    const r = run(['--cases', casesFile('plain-case')]);
    expect(r.stdout).toContain('DIVERGE plain-case');
    expect(r.code).toBe(1);
  });

  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty'])(
    'does not silently accept a diverging case labelled %s',
    (label) => {
      // The bug: every inherited key resolved truthy, so a case with one of
      // these labels reported `accept` and the run exited 0 -- a parity
      // failure suppressed by the tool whose only job is finding them.
      const r = run(['--cases', casesFile(label)]);
      expect(r.stdout).toContain(`DIVERGE ${label}`);
      expect(r.stdout).not.toContain(`accept ${label}`);
      expect(r.code).toBe(1);
    },
  );

  it('still honours a genuine accept entry', () => {
    const r = run(['--cases', casesFile('known', { known: 'documented gap' })]);
    expect(r.stdout).toContain('accept known');
    expect(r.stdout).toContain('documented gap');
    expect(r.code).toBe(0);
  });
});

describe('exit contract', () => {
  it('returns a code instead of calling process.exit', () => {
    // main() used to be unexported and to exit the process, which is why none
    // of this file could have been written before.
    const r = run(['--cases', casesFile('plain-case')]);
    expect(typeof r.code).toBe('number');
  });
});

describe('zero denominator (#1936)', () => {
  it('abstains with exit 3 on an empty cases list', () => {
    // The bug: zero cases compared printed a zero-count summary and exited 0,
    // so a parity gate that checked nothing reported a pass (ADR 0009).
    const r = run(['--cases', rawCasesFile({ ...AGREEING, cases: [] })]);
    expect(r.code).toBe(3);
    expect(r.stdout).toContain('ABSTAINED');
    expect(r.stdout).toContain('0 cases');
    expect(r.stdout).toContain('this is not a pass');
    expect(r.stdout).not.toContain('0 ok, 0 accepted, 0 DIVERGE');
  });

  it('is a usage error, not a stack trace, when `cases` is missing', () => {
    const file = rawCasesFile({ ...AGREEING });
    const r = run(['--cases', file]);
    expect(r.code).toBe(2);
    expect(r.stderr.split('\n')).toHaveLength(1);
    expect(r.stderr).toContain('canary-shadow: error:');
    expect(r.stderr).toContain(file);
    expect(r.stderr).toContain('"cases"');
    expect(r.stderr).not.toMatch(/TypeError|\n\s+at /);
  });

  it.each([
    ['an object', {}],
    ['a string', 'nope'],
    ['null', null],
  ])('is a usage error when `cases` is %s', (_kind, cases) => {
    const r = run(['--cases', rawCasesFile({ ...AGREEING, cases })]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('"cases" must be an array');
  });

  it('control: one agreeing case still passes with exit 0', () => {
    const body = { ...AGREEING, cases: [{ label: 'one', argv: [] }] };
    const r = run(['--cases', rawCasesFile(body)]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('1 ok, 0 accepted, 0 DIVERGE (1 cases)');
    expect(r.stdout).not.toContain('ABSTAINED');
    expect(r.stderr).toBe('');
  });
});

describe('cases-file usage errors (#1971)', () => {
  const cli = fileURLToPath(
    new URL('../claude-code/canary-shadow/scripts/cli.mjs', import.meta.url),
  );

  it.each(['invalid JSON', 'missing file'])(
    'reports %s as exit 2 rather than a divergence',
    (kind) => {
      const file = path.join(tmp(), 'cases.json');
      if (kind === 'invalid JSON') fs.writeFileSync(file, '{invalid');
      const result = spawnSync(process.execPath, [cli, '--cases', file], {
        encoding: 'utf-8',
      });
      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr.trim().split('\n')).toHaveLength(1);
      expect(result.stderr).toContain('canary-shadow: error:');
      expect(result.stderr).toContain(file);
      expect(result.stderr).toContain(
        kind === 'invalid JSON' ? 'invalid JSON' : 'ENOENT',
      );
      expect(result.stderr).not.toMatch(/SyntaxError|\n\s+at /);
    },
  );

  it('documents all four exit codes in help', () => {
    const r = run(['--help']);
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('0  all cases matched or accepted');
    expect(r.stdout).toContain('1  unaccepted divergence');
    expect(r.stdout).toContain('2  usage error');
    expect(r.stdout).toContain('3  abstained');
  });
});
