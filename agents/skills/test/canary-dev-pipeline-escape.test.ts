/**
 * canary-dev-pipeline (#666) -- the JSON extras on top of the shared hardening
 * module. Values come from git, file names and other skills' findings, so none
 * of them is trusted to be a single, plain, short line. `clean` and `md` moved
 * to lib/hardening/text.mjs (#1906), tested in hardening-*.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { MAX_TEXT } from '../lib/hardening/text.mjs';
import {
  cleanDeep,
  escapeRegExp,
} from '../claude-code/canary-dev-pipeline/scripts/escape.mjs';

describe('cleanDeep', () => {
  it('cleans every string in a JSON value and leaves other scalars alone', () => {
    const value = {
      a: 'x\x1b[1m\ny',
      b: [1, true, null, 'p\u0007q'],
      c: { d: 'ok' },
    };
    expect(cleanDeep(value)).toEqual({
      a: 'x y',
      b: [1, true, null, 'p q'],
      c: { d: 'ok' },
    });
  });

  it('collapses whitespace and deletes format characters (#1906 policy change)', () => {
    // dev-pipeline's old `clean` kept whitespace runs and passed U+200B,
    // U+061C and the rest of \p{Cf}; the shared `plain` does neither.
    expect(cleanDeep({ k: '  a   b\u200b\u061cc  ' })).toEqual({ k: 'a bc' });
  });

  it('cleans keys as well as values', () => {
    expect(cleanDeep({ 'k\n1': 'v' })).toEqual({ 'k 1': 'v' });
  });

  it('never lets two keys that collide after cleaning overwrite each other', () => {
    // Two file paths that differ only by a control character clean to the
    // same text. Both findings must survive; the later key gets a suffix.
    const out = cleanDeep({
      'src/a\nb.ts': 'first',
      'src/a\rb.ts': 'second',
      'src/a\tb.ts': 'third',
    }) as Record<string, string>;
    expect(Object.values(out).sort()).toEqual(['first', 'second', 'third']);
    expect(Object.keys(out)).toEqual([
      'src/a b.ts',
      'src/a b.ts~2',
      'src/a b.ts~3',
    ]);
  });

  it('never collides a suffixed key with a real key of the same text', () => {
    const out = cleanDeep({
      'k\n': 1,
      'k ~2': 2,
      'k\r': 3,
    }) as Record<string, number>;
    expect(Object.values(out).sort()).toEqual([1, 2, 3]);
    expect(new Set(Object.keys(out)).size).toBe(3);
  });

  it('clamps keys at the JSON limit, not the display limit', () => {
    const a = `${'x'.repeat(MAX_TEXT + 10)}A`;
    const b = `${'x'.repeat(MAX_TEXT + 10)}B`;
    const out = cleanDeep({ [a]: 1, [b]: 2 }) as Record<string, number>;
    expect(Object.keys(out)).toEqual([a, b]);
  });
});

describe('escapeRegExp', () => {
  it('escapes every regex metacharacter so the text matches only itself', () => {
    const text = 'a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o/p-q';
    const re = new RegExp(`^${escapeRegExp(text)}$`);
    expect(re.test(text)).toBe(true);
    expect(re.test('aXb*c+d?e^f$g{h}i(j)k|l[m]n\\o/p-q')).toBe(false);
  });
});
