// #1808: `canary-katana --check` printed test-file paths and test titles raw
// (CWE-150), the same class #1740 closed for critical-area paths.
//
// Git allows ESC, CR/LF, C1 controls and bidi overrides in a file name, and a
// test title is source text. Both reached the `✗ <file>:<line> "<test>"`
// line, the copy-pasteable `fix:` command and the focus-marker line, then
// stdout unescaped: an ESC sequence could rewrite the screen, a newline could
// forge an extra output line, and U+202E could reorder the `fix:` command the
// operator copies. The text path now shows every \p{C} (and U+2028/2029) as a
// visible escape, with the same `visible()` the #1740 sink uses.
//
// Every control and invisible character below is written as a `\u` escape,
// never as a raw byte (CWE-1007).

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/canary-katana/scripts/cli.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

// ESC (a screen-clear CSI), a newline, a C1 CSI and a right-to-left override.
const HOSTILE = '\u001b[2J\n\u009b31m\u202e';
const FILE = `tests/${HOSTILE}cart.test.ts`;
// A title is one source line, so it carries every control but the newline.
const TITLE_HOSTILE = '\u001b[2J\u009b31m\u202e';

const SOURCE = `import { describe, it, expect } from 'vitest';

describe('cart', () => {
  it.skip('parks ${TITLE_HOSTILE} the cart', () => {
    expect(1).toBe(1);
  });

  it.only('focuses ${TITLE_HOSTILE} the cart', () => {
    expect(1).toBe(1);
  });
});
`;

function runCheck() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-check-cc-'));
  tmps.push(dir);
  fs.mkdirSync(path.dirname(path.join(dir, FILE)), { recursive: true });
  fs.writeFileSync(path.join(dir, FILE), SOURCE);
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    out.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const code = main(['--check', '--repo', dir]);
  vi.restoreAllMocks();
  return { code, text: out.join('\n') };
}

describe('katana --check prints paths and titles escaped (#1808)', () => {
  it('no raw \\p{C} character reaches stdout on the text path', () => {
    const { code, text } = runCheck();
    // The fixture reached all three sinks, so this is not a vacuous pass.
    expect(code).toBe(1);
    expect(text).toContain('has no ledger row');
    expect(text).toContain('fix:');
    expect(text).toContain('focuses a test');
    for (const line of text.split('\n')) {
      expect(line).not.toMatch(/[\p{C}\u2028\u2029]/u);
    }
  });

  it('shows ESC, the newline, the C1 control and U+202E as visible escapes', () => {
    const { text } = runCheck();
    const shown = 'tests/\\x1b[2J\\x0a\\x9b31m\\u{202e}cart.test.ts';
    const lines = text.split('\n');
    // The unledgered-skip line, its fix command and the focus line each carry
    // the escaped path rather than a forged line break.
    expect(lines.find((l) => l.includes('has no ledger row'))).toContain(shown);
    expect(lines.find((l) => l.includes('fix:'))).toContain(shown);
    expect(lines.find((l) => l.includes('focuses a test'))).toContain(shown);
    expect(text).toContain('parks \\x1b[2J\\x9b31m\\u{202e} the cart');
  });
});

// #1848: the stdout half above left the two stderr echoes in `runCheck()` raw.
// A ledger that is not valid JSON makes the parser quote its own source, so an
// ESC/OSC 8 sequence planted in the file reached stderr byte for byte; an
// error thrown mid-run (a `--record` write under a path holding an ESC) did
// the same through the other echo. Both now pass through `visible()`.

// A screen-clearing CSI, an OSC 8 hyperlink (ESC-terminated) and a C1 CSI.
const STDERR_HOSTILE =
  '\u001b[2J\u001b]8;;http://example.invalid\u001b\\click\u001b]8;;\u001b\\\u009b31m';

/** Run `--check` with `extra` args in a repo holding one ledgered-or-not skip. */
function runCheckStderr(extra: (dir: string) => string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-check-err-'));
  tmps.push(dir);
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(
    path.join(dir, 'tests', 'a.test.ts'),
    "it.skip('parked', () => {});\n",
  );
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  const code = main(['--check', '--repo', dir, ...extra(dir)]);
  vi.restoreAllMocks();
  return { code, err: err.join('\n') };
}

describe('katana --check echoes errors to stderr escaped (#1848)', () => {
  it('an unreadable ledger quoting a control sequence reaches stderr escaped', () => {
    const { code, err } = runCheckStderr((dir) => {
      const file = path.join(dir, 'ledger.json');
      // Invalid JSON whose parse error quotes the planted bytes.
      fs.writeFileSync(file, `{"entries": [${STDERR_HOSTILE}`);
      return ['--ledger', file];
    });
    expect(code).toBe(3);
    expect(err).toContain('ledger is not valid JSON');
    // The message is still there, with the ESC shown rather than sent.
    expect(err).toContain('\\x1b');
    expect(err).not.toMatch(/[\p{C}\u2028\u2029]/u);
  });

  it('an error thrown mid-run reaches stderr escaped', () => {
    const { code, err } = runCheckStderr((dir) => {
      // A regular file where --record must create a directory: the write
      // throws, and the OS error names the path with its ESC in it.
      const blocker = path.join(dir, `blk\u001b[2J`);
      fs.writeFileSync(blocker, 'x');
      return ['--record', '--ledger', path.join(blocker, 'ledger.json')];
    });
    expect(code).toBe(1);
    expect(err).toContain('blk\\x1b[2J');
    expect(err).not.toMatch(/[\p{C}\u2028\u2029]/u);
  });
});
