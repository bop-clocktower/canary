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

describe('unreadable cases file (#1971)', () => {
  // The bug: a cases file that does not parse, or is not there, exited 1 --
  // the code that means "divergence found" -- so a CI gate read a typo in the
  // config as a parity failure. Both are usage errors, like a bad `cases`.
  it('is a usage error naming the file when it is not valid JSON', () => {
    const dir = tmp();
    const file = path.join(dir, 'broken-cases.json');
    // An ESC and a marker in the bytes: neither may reach stderr (#1965).
    fs.writeFileSync(file, '{"cases": [\x1b[31mSECRET-BYTES');
    const r = run(['--cases', file]);
    expect(r.code).toBe(2);
    expect(r.stderr.split('\n')).toHaveLength(1);
    expect(r.stderr).toContain('canary-shadow: error:');
    expect(r.stderr).toContain('broken-cases.json');
    expect(r.stderr).toContain('not valid JSON');
    expect(r.stderr).not.toContain('SECRET-BYTES');
    expect(r.stderr).not.toContain('\x1b');
    expect(r.stdout).toBe('');
  });

  it('is a usage error naming the file when it does not exist', () => {
    const file = path.join(tmp(), 'missing-cases.json');
    const r = run(['--cases', file]);
    expect(r.code).toBe(2);
    expect(r.stderr.split('\n')).toHaveLength(1);
    expect(r.stderr).toContain('canary-shadow: error:');
    expect(r.stderr).toContain('missing-cases.json');
    expect(r.stderr).toContain('ENOENT');
    expect(r.stdout).toBe('');
  });

  it('shows a control character in the path as its code point', () => {
    const file = path.join(tmp(), 'gone\x1b[2J.json');
    const r = run(['--cases', file]);
    expect(r.code).toBe(2);
    expect(r.stderr).not.toContain('\x1b');
    expect(r.stderr).toContain('gone\\x1b[2J.json');
  });

  it('control: a real divergence still exits 1', () => {
    const r = run(['--cases', casesFile('drift')]);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('DIVERGE drift');
    expect(r.stderr).toBe('');
  });

  it('control: a clean run still exits 0', () => {
    const body = { ...AGREEING, cases: [{ label: 'same', argv: [] }] };
    const r = run(['--cases', rawCasesFile(body)]);
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('');
  });
});

describe('as a real process (#1992)', () => {
  // Every test above calls main() in-process. Only the last line of cli.mjs,
  // `process.exitCode = main(...)`, turns that return value into the status a
  // CI step sees, and nothing else runs it. Drop it, or call main() without
  // assigning, and the in-process tests stay green while a usage error and a
  // divergence both exit 0. Ported from ryrk1020's #1992.
  const cli = fileURLToPath(
    new URL('../claude-code/canary-shadow/scripts/cli.mjs', import.meta.url),
  );
  const spawn = (args: string[]) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: 'utf-8' });

  it.each(['invalid JSON', 'missing file'])(
    'exits 2 on a %s, with one stderr line and no stack trace',
    (kind) => {
      const file = path.join(tmp(), 'cases.json');
      if (kind === 'invalid JSON') fs.writeFileSync(file, '{invalid');
      const r = spawn(['--cases', file]);
      expect(r.status).toBe(2);
      expect(r.stdout).toBe('');
      expect(r.stderr.trim().split('\n')).toHaveLength(1);
      expect(r.stderr).toContain('canary-shadow: error:');
      // A stack frame, not the word: jsonErrorReason names the error class.
      expect(r.stderr).not.toMatch(/^\s+at /m);
    },
  );

  it('exits 1 on a real divergence', () => {
    expect(spawn(['--cases', casesFile('drift')]).status).toBe(1);
  });

  it('exits 3 on an empty cases list', () => {
    const r = spawn(['--cases', rawCasesFile({ ...AGREEING, cases: [] })]);
    expect(r.status).toBe(3);
  });

  it('exits 0 on a clean run', () => {
    const body = { ...AGREEING, cases: [{ label: 'same', argv: [] }] };
    expect(spawn(['--cases', rawCasesFile(body)]).status).toBe(0);
  });
});

describe('--help', () => {
  it('lists every exit code, matching SKILL.md Phase 2', () => {
    const r = run(['--help']);
    expect(r.code).toBe(0);
    const help = r.stdout.replace(/\s+/g, ' ');
    expect(help).toMatch(/exit codes: 0 [^,]+, 1 [^,]+, 2 [^,]+, 3 /);
    expect(help).toContain('1 an un-accepted divergence remains');
    expect(help).toContain('2 usage error');
    expect(help).toContain('3 abstained');
  });
});
