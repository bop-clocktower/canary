// #1959: canary-blackhawk and canary-savant echoed each flagged source line,
// and its file path, to stdout raw in text mode (CWE-150). A trailing comment
// on a flagged line could carry an OSC title sequence, a right-to-left
// override or a zero-width space into the CI log of `harness-quality.yml`'s
// strict steps, which run on fork pull requests, or into an operator's
// terminal.
//
// The text report now shows every \p{C} (and U+2028/2029) as a visible
// escape, through the shared hardening `visible()`, so the reader still sees
// the hidden bytes the scanner flagged. Detection, the --json payload and the
// baseline identity are unchanged: they keep the snippet as scanned.
//
// Every control and invisible character below is written as a `\u` escape,
// never as a raw byte (CWE-1007).

import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SKILLS = path.resolve(__dirname, '..', 'claude-code');
const cliOf = (tool: string) =>
  path.join(SKILLS, `canary-${tool}`, 'scripts', 'cli.mjs');

// Probe p05: an OSC 0 (set terminal title) ended by BEL, a right-to-left
// override and a zero-width space, in a trailing comment.
const TAIL = ' // \u001b]0;pwn\u0007 \u202e rev \u200b zw';
const SHOWN = ' // \\x1b]0;pwn\\x07 \\u{202e} rev \\u{200b} zw';
const RAW = /[\u001b\u0007\u202e\u200b]/u;

const source = (tail: string) =>
  [
    "import { it, expect } from 'vitest';",
    `let shared = [];${tail}`,
    "it('a', () => {",
    `  shared.push(1);${tail}`,
    `  expect(Date.now()).toBeGreaterThan(0);${tail}`,
    '});',
    '',
  ].join('\n');

const tmps: string[] = [];
afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

function fixture(name: string, tail: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inert-snippets-'));
  tmps.push(dir);
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source(tail));
  return file;
}

function run(tool: string, args: string[]) {
  const res = spawnSync(process.execPath, [cliOf(tool), ...args], {
    encoding: 'utf8',
  });
  return { code: res.status, out: res.stdout };
}

const CASES = [
  ['blackhawk', 'expect(Date.now()).toBeGreaterThan(0);'],
  ['savant', 'let shared = [];'],
] as const;

describe.each(CASES)('canary-%s text report (#1959)', (tool, flagged) => {
  it('shows each hidden byte of a flagged line as an escape', () => {
    const { code, out } = run(tool, [fixture('p05.test.ts', TAIL)]);
    expect(code).toBe(0);
    expect(out).not.toMatch(RAW);
    expect(out).toContain(`      ${flagged}${SHOWN}\n`);
  });

  it('prints an ordinary flagged line unchanged', () => {
    const { out } = run(tool, [fixture('plain.test.ts', '')]);
    expect(out).toContain(`      ${flagged}\n`);
    expect(out).not.toContain('\\x');
  });

  it('shows a hostile file path inertly', () => {
    const file = fixture('a\u001b[2J\u202eb/p05.test.ts', '');
    const { out } = run(tool, [file]);
    expect(out).not.toMatch(RAW);
    expect(out).toContain('a\\x1b[2J\\u{202e}b/p05.test.ts:');
  });

  it('keeps the raw snippet in --json output', () => {
    const { out } = run(tool, ['--json', fixture('p05.test.ts', TAIL)]);
    const { findings } = JSON.parse(out) as {
      findings: Array<{ snippet: string }>;
    };
    expect(findings.map((f) => f.snippet)).toContain(`${flagged}${TAIL}`);
  });

  it('keys the baseline on the raw snippet, and lists NEW inertly', () => {
    const file = fixture('p05.test.ts', TAIL);
    const bl = path.join(path.dirname(file), 'baseline.json');
    expect(run(tool, ['--update-baseline', bl, file]).code).toBe(0);
    const anchors = (
      JSON.parse(fs.readFileSync(bl, 'utf8')) as {
        findings: Array<{ anchor: string }>;
      }
    ).findings.map((f) => f.anchor);
    // Identity is the snippet as scanned, so no existing baseline churns.
    expect(anchors).toContain(`${flagged}${TAIL}`);
    expect(run(tool, ['--baseline', bl, file]).code).toBe(0);

    // An empty baseline makes every finding NEW, and NEW echoes the anchor.
    fs.writeFileSync(
      bl,
      fs
        .readFileSync(bl, 'utf8')
        .replace(/"findings": \[[\s\S]*\]/, '"findings": []'),
    );
    const { code, out } = run(tool, ['--baseline', bl, file]);
    expect(code).toBe(1);
    expect(out).toMatch(/ {2}NEW {3}/);
    expect(out).not.toMatch(RAW);
    expect(out).toContain(`${flagged}${SHOWN} (x1)`);
  });
});
