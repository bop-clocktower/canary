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
