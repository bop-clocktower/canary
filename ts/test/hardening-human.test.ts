/**
 * The human-output helpers the `canary` CLI wraps repository text in (#1966).
 * Each is built on the ADR 0051 policy in src/core/hardening/, so these cases
 * pin only what each helper adds: `text`'s wider clamp, `block`'s kept line
 * structure and `runnerOutput`'s kept SGR colour.
 */
import { describe, expect, it } from 'vitest';

import {
  MAX_LINE,
  block,
  runnerOutput,
  text,
  visible,
} from '../src/core/hardening/human.js';

// The planted hostile value: an ESC colour and an OSC 8 link, a bidi
// override, a zero-width space, a C1 CSI, and a newline that forges a line.
const HOSTILE =
  'a\u001b[31mred\u001b]8;;https://evil.test\u0007L\u001b]8;;\u0007' +
  '\u202Eb\u200Bc\u009B2Jd\n\u2705 All checks passed';
const RAW = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

describe('text: one inert line', () => {
  it('flattens every planted class onto one line', () => {
    expect(text(HOSTILE)).toBe('aredLbcd \u2705 All checks passed');
  });

  it('prints a normal value unchanged', () => {
    expect(text('canary-katana: quarantine ledger (v2)')).toBe(
      'canary-katana: quarantine ledger (v2)',
    );
  });

  it('clamps at MAX_LINE code points, not the 200 default', () => {
    expect(text('x'.repeat(MAX_LINE))).toHaveLength(MAX_LINE);
    expect(text('x'.repeat(MAX_LINE + 1))).toBe(
      'x'.repeat(MAX_LINE - 3) + '...',
    );
  });

  it('counts a surrogate pair as one and never cuts it in half', () => {
    const bird = '\u{1F426}'; // astral: two UTF-16 units, one code point
    expect(text(bird.repeat(MAX_LINE))).toBe(bird.repeat(MAX_LINE));
    expect(text(bird.repeat(MAX_LINE + 1))).toBe(
      bird.repeat(MAX_LINE - 3) + '...',
    );
  });
});

describe('block: a multi-line body, shown as typed', () => {
  it('keeps the lines but shows every hidden character', () => {
    const out = block(HOSTILE);
    expect(out.split('\n')).toHaveLength(2);
    for (const line of out.split('\n')) expect(line).not.toMatch(RAW);
    expect(out).toContain('\\x1b[31m');
    expect(out).toContain('\\u{202e}');
    expect(out).toContain('\\x9b2J');
  });

  it('reads CRLF and CR line ends as line breaks, not hidden bytes', () => {
    expect(block('a\r\nb\rc')).toBe('a\nb\nc');
  });

  it('shows a U+2028 inside a line instead of breaking on it', () => {
    expect(block('a\u2028b')).toBe('a\\u{2028}b');
  });

  it('prints a normal Markdown body unchanged', () => {
    const body = '# Title\n\n- one `two`\n\n```sh\nnpx canary run\n```\n';
    expect(block(body)).toBe(body);
  });
});

describe('runnerOutput: verbatim runner output, minus what can deceive', () => {
  it('keeps SGR colour and newlines', () => {
    const out =
      ' \u001b[32m\u2713\u001b[0m adds\n \u001b[1;31mFAIL\u001b[22;39m x\n';
    expect(runnerOutput(out)).toBe(out);
  });

  it('keeps 256-colour and truecolour SGR, whose arguments may be 8', () => {
    const out = '\u001b[38;5;8mgrey\u001b[48;2;8;8;8mbg\u001b[0m';
    expect(runnerOutput(out)).toBe(out);
  });

  it('drops conceal (SGR 8), which hides text in plain sight', () => {
    expect(runnerOutput('a\u001b[8mhidden\u001b[0m')).toBe('ahidden\u001b[0m');
    expect(runnerOutput('a\u001b[1;08mhidden')).toBe('ahidden');
  });

  it('strips OSC links, cursor and erase sequences, bidi, Cf and C1', () => {
    const out = runnerOutput(HOSTILE);
    expect(out).toBe('a\u001b[31mredLbcd\n\u2705 All checks passed');
  });

  it('stops an unterminated OSC at the line end, hiding no later line', () => {
    expect(runnerOutput('a\u001b]0;title\nFAIL x\n')).toBe('a\nFAIL x\n');
  });

  it('turns a bare CR into a line break, so no line is overwritten', () => {
    expect(runnerOutput('PASS 1\rFAIL 1\r\nok')).toBe('PASS 1\nFAIL 1\nok');
  });

  it('keeps tabs and drops other C0 controls and DEL', () => {
    expect(runnerOutput('a\tb\u0008c\u0007d\u007Fe\u0000f')).toBe('a\tbcdef');
  });

  it('drops an nF ESC sequence whole, final byte included (#2005)', () => {
    expect(runnerOutput('a\u001b(Bb \u001b#8c \u001b Fd \u001b%Ge')).toBe(
      'ab c d e',
    );
    expect(runnerOutput('a \u001b(0\u001b)B b\u001b(B(c)')).toBe('a  b(c)');
    // A lone ESC, or ESC before a control, still drops only the ESC.
    expect(runnerOutput('a\u001b\nb\u001b')).toBe('a\nb');
  });

  it('keeps a C1-form SGR colour, as an SGR', () => {
    expect(runnerOutput('\u009B31mred')).toBe('\u009B31mred');
  });

  it('splits a CI runner command, and leaves a test id as typed (#2079)', () => {
    expect(
      runnerOutput('ok\r::error::a\n x ##[error]b\n##vso[c.d]e\na.py::test_x'),
    ).toBe('ok\n: :error::a\n x ## [error]b\n## vso[c.d]e\na.py::test_x');
    // Dropping a hidden character must not join a pair.
    expect(runnerOutput(':\u200b:error::a #\u200b#[error]b')).toBe(
      ': :error::a ## [error]b',
    );
  });
});

describe('visible: one line as typed', () => {
  it('splits a CI runner command (#2079)', () => {
    expect(visible('<b> "##[error]a"', { quote: false })).toBe(
      '<b> "## [error]a"',
    );
    expect(visible('  ::error::a', { quote: false })).toBe('  : :error::a');
  });
});
