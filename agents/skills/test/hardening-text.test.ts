// Unit tests for the shared skill hardening module's text helpers (ADR 0051,
// #1906): the behaviour the corpus rows do not pin one class at a time.
import { describe, expect, it } from 'vitest';

import { MAX_TEXT, md, plain } from '../lib/hardening/text.mjs';
import { visible } from '../lib/hardening/visible.mjs';

describe('plain', () => {
  it('prints nothing for null and undefined, and stringifies the rest', () => {
    expect(plain(null)).toBe('');
    expect(plain(undefined)).toBe('');
    expect(plain(42)).toBe('42');
  });

  it('collapses whitespace runs and trims', () => {
    expect(plain('  a \t\n  b  ')).toBe('a b');
  });

  it('strips the C1 forms of CSI and OSC, and an OSC ended by U+009C', () => {
    expect(plain('a\u009b1;2Hb')).toBe('ab');
    expect(plain('a\u009d0;title\u0007b')).toBe('ab');
    expect(plain('a\u001b]0;title\u009cb')).toBe('ab');
  });

  it('keeps a joined word joined: format characters are deleted, not spaced', () => {
    expect(plain('pass\u200bword')).toBe('password');
  });

  it('clamps by code point with a visible ellipsis, never splitting a pair', () => {
    expect(plain('x'.repeat(MAX_TEXT))).toBe('x'.repeat(MAX_TEXT));
    expect(plain('x'.repeat(MAX_TEXT + 1))).toBe(
      `${'x'.repeat(MAX_TEXT - 3)}...`,
    );
    expect(plain('\u{1f600}'.repeat(5), 4)).toBe('\u{1f600}...');
  });

  it('clamps after cleaning, so stripped characters do not use up the budget', () => {
    expect(plain(`${'\u200b'.repeat(50)}abc`, 3)).toBe('abc');
  });

  it('defaults to a 200 code-point clamp', () => {
    expect(MAX_TEXT).toBe(200);
  });
});

describe('md', () => {
  it('escapes every Markdown metacharacter', () => {
    expect(md('\\`*_[]()#+!|<>~{}&')).toBe(
      '\\\\\\`\\*\\_\\[\\]\\(\\)\\#\\+\\!\\|\\<\\>\\~\\{\\}\\&',
    );
  });

  it('strips input format characters before it defangs (breaker ordering)', () => {
    // A zero-width character planted inside a trigger hides it from a
    // defang that runs first; stripped first, the trigger is caught.
    expect(md('ht\u200btps:/\u200b/evil.test')).toBe('https\\[:\\]//evil.test');
    expect(md('w\u2060ww.evil.test')).toBe('www\\[.\\]evil.test');
    expect(md('\u200b@octocat')).toBe('\\[@\\]octocat');
  });

  it('adds no invisible breaker of its own', () => {
    expect(md('https://a.test www.b.test c@d.test')).not.toMatch(/\p{Cf}/u);
  });

  it('clamps before escaping, so no escape is cut in half', () => {
    expect(md('*'.repeat(10), 5)).toBe('\\*\\*...');
  });
});

describe('visible', () => {
  it('quotes, and escapes a backslash and a quote before anything else', () => {
    expect(visible('a"b\\x1b')).toBe('"a\\"b\\\\x1b"');
  });

  it('escapes the code point, not its UTF-16 units', () => {
    expect(visible('\u{e0041}')).toBe('"\\u{e0041}"');
  });

  it('escapes lone surrogates, private use and unassigned code points', () => {
    expect(visible('\ud800\ue000\u0378')).toBe('"\\u{d800}\\u{e000}\\u{378}"');
  });

  it('leaves printable text, non-ASCII letters included, as written', () => {
    expect(visible('caf\u00e9 \u65e5\u672c')).toBe('"caf\u00e9 \u65e5\u672c"');
  });

  it('can escape a whole line without quoting it', () => {
    expect(visible('a\u001b[2Jb \\ "c"', { quote: false })).toBe(
      'a\\x1b[2Jb \\ "c"',
    );
  });

  it('prints nothing visible for null as an empty quoted value', () => {
    expect(visible(null)).toBe('""');
  });
});
