/**
 * canary-ivy hardening parity (#1780): symlinks never pull an outside file
 * into a scan, and no error message quotes the bytes of a file ivy read.
 * Inputs are synthetic and written to temp directories.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/canary-ivy/scripts/cli.mjs';
import { scanFixtures } from '../claude-code/canary-ivy/scripts/fixtures.mjs';
import { walkTestFiles } from '../claude-code/canary-ivy/scripts/walk.mjs';
import {
  jsonErrorReason,
  systemErrorReason,
} from '../claude-code/canary-ivy/scripts/safe-read.mjs';

/** Bytes that must never be echoed back by any output surface. */
const MARKER = 'IVYMARKER7f3c';

const SETUP = [
  'beforeEach(() => {',
  `  store = createStore('${MARKER}');`,
  '  store.load(seed);',
  '});',
].join('\n');

const tmps: string[] = [];
function tmp(files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-ivy-hard-'));
  tmps.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

function run(argv: string[]) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
    stdout.push(a.join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    stderr.push(a.join(' '));
  });
  const code = main(argv);
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

/** A scanned root holding a symlinked file and a symlinked directory, both
 * pointing at an outside tree whose setup bodies carry MARKER. */
function rootWithLinksOut() {
  const outside = tmp({ 'a.test.ts': SETUP, 'b.test.ts': SETUP });
  const root = tmp({ 'own.test.ts': 'it("x", () => {});' });
  fs.symlinkSync(
    path.join(outside, 'a.test.ts'),
    path.join(root, 'link.test.ts'),
  );
  fs.symlinkSync(outside, path.join(root, 'linked-dir'));
  return { root, outside };
}

describe('symlinks', () => {
  it('refuses symlinked entries in a scanned tree and names each one', () => {
    const { root } = rootWithLinksOut();
    const { files, refused } = walkTestFiles([root]);
    expect(files.map((f: string) => path.basename(f))).toEqual(['own.test.ts']);
    expect(refused.map((r: string) => path.basename(r)).sort()).toEqual([
      'link.test.ts',
      'linked-dir',
    ]);
    const scan = scanFixtures([root], root);
    expect(scan.groups).toEqual([]);
    expect(scan.unread).toEqual([
      { file: 'link.test.ts', reason: 'symlink' },
      { file: 'linked-dir', reason: 'symlink' },
    ]);
  });

  it('refuses a symlink named directly as a path', () => {
    const { root } = rootWithLinksOut();
    const scan = scanFixtures([path.join(root, 'link.test.ts')], root);
    expect(scan.filesScanned).toBe(0);
    expect(scan.unread).toEqual([{ file: 'link.test.ts', reason: 'symlink' }]);
  });

  it('never reads the outside file: its bytes reach no output', () => {
    const { root } = rootWithLinksOut();
    const out = path.join(tmp(), 'ivy.md');
    const hist = path.join(tmp(), 'h.jsonl');
    fs.writeFileSync(hist, '');
    const md = run([root, '--history', hist, '--out', out]);
    const json = run([root, '--history', hist, '--json']);
    expect(md.code).toBe(0);
    expect(md.stdout).toContain('link.test.ts: symlink');
    for (const text of [
      md.stdout,
      md.stderr,
      json.stdout,
      fs.readFileSync(out, 'utf8'),
    ]) {
      expect(text).not.toContain(MARKER);
    }
  });

  it('refuses a symlinked --coverage or --history file with exit 1', () => {
    const dir = tmp({ 'real.json': '{}', 'real.jsonl': '' });
    fs.symlinkSync(path.join(dir, 'real.json'), path.join(dir, 'cov.json'));
    fs.symlinkSync(path.join(dir, 'real.jsonl'), path.join(dir, 'h.jsonl'));
    const cov = run([dir, '--coverage', path.join(dir, 'cov.json')]);
    expect(cov.code).toBe(1);
    expect(cov.stderr).toMatch(
      /^canary-ivy: coverage file not read \(symlink\): /,
    );
    const hist = run([dir, '--history', path.join(dir, 'h.jsonl')]);
    expect(hist.code).toBe(1);
    expect(hist.stderr).toMatch(
      /^canary-ivy: history store not read \(symlink\): /,
    );
  });
});

describe('no file bytes in error messages', () => {
  it('a malformed coverage file is named by error and position only', () => {
    const dir = tmp({ 'cov.json': `{"${MARKER}": nope}` });
    const out = run([dir, '--coverage', path.join(dir, 'cov.json')]);
    expect(out.code).toBe(1);
    expect(out.stderr).toMatch(
      /not valid JSON: SyntaxError (at position \d+|\(no position given\))/,
    );
    expect(out.stdout + out.stderr).not.toContain(MARKER);
  });

  it('a malformed history line is named by error and position only', () => {
    const dir = tmp({ 'h.jsonl': `{"run_id": "${MARKER}" oops}\n` });
    const out = run([dir, '--history', path.join(dir, 'h.jsonl')]);
    expect(out.code).toBe(1);
    expect(out.stderr).toMatch(/line 1: not valid JSON: SyntaxError/);
    expect(out.stdout + out.stderr).not.toContain(MARKER);
  });

  it('a bad schema_version or line list never echoes the value or test id', () => {
    const dir = tmp({
      'h.jsonl': JSON.stringify({ schema_version: MARKER }),
      'cov.json': JSON.stringify({
        schema_version: 1,
        tests: { [MARKER]: { 'a.py': ['x'] } },
      }),
    });
    const hist = run([dir, '--history', path.join(dir, 'h.jsonl')]);
    expect(hist.stderr).toContain('unsupported schema_version (a string)');
    const cov = run([dir, '--coverage', path.join(dir, 'cov.json')]);
    expect(cov.stderr).toContain('test 1 in file order');
    for (const o of [hist, cov]) {
      expect(o.code).toBe(1);
      expect(o.stdout + o.stderr).not.toContain(MARKER);
    }
  });

  it('an --out failure prints the error code, not the message', () => {
    const dir = tmp();
    const hist = path.join(dir, 'h.jsonl');
    fs.writeFileSync(hist, '');
    const out = run([dir, '--history', hist, '--out', dir]);
    expect(out.code).toBe(1);
    expect(out.stderr).toBe('canary-ivy: cannot write artifact: EISDIR');
  });

  it('reason helpers take only a name, a code and a number', () => {
    expect(
      jsonErrorReason(
        new SyntaxError(`Unexpected token in "${MARKER}" at position 12`),
      ),
    ).toBe('not valid JSON: SyntaxError at position 12');
    expect(jsonErrorReason(new SyntaxError(`bad ${MARKER}`))).toBe(
      'not valid JSON: SyntaxError (no position given)',
    );
    const sys = Object.assign(new Error(`EACCES: ${MARKER}`), {
      code: 'EACCES',
    });
    expect(systemErrorReason(sys)).toBe('EACCES');
    expect(systemErrorReason(new TypeError(MARKER))).toBe('TypeError');
  });
});
