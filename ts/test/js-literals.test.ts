/**
 * A `/` after a `)` (#2127): a regex where the paren closes the head of an
 * `if`, `while`, `for` or `with`, a division after any other. The skills carry
 * a copy of the lexer, so every case runs through both.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';
import * as engine from '../src/core/js-literals.js';
import { maskJsxText } from '../src/core/jsx-text.js';
import { blankNonCode } from '../src/core/string-literals.js';

type Lexer = Pick<typeof engine, 'commentEnd' | 'literalEnd'>;

const SKILLS = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../agents/skills/lib/js-literals.mjs',
);
const skill = (await import(pathToFileURL(SKILLS).href)) as Lexer;

/** Every comment and literal in `code`, read as the callers walk it. */
function tokens(lexer: Lexer, code: string): string[] {
  const out: string[] = [];
  let last = -1;
  for (let i = 0; i < code.length; i += 1) {
    if (/\s/.test(code[i]!)) continue;
    const comment = lexer.commentEnd(code, i);
    const end = comment ?? lexer.literalEnd(code, i, last);
    if (end !== null) out.push(code.slice(i, end));
    if (end !== null) i = end - 1;
    if (comment === null) last = i;
  }
  return out;
}

describe.each([
  ['engine', engine as Lexer],
  ['skills', skill],
])('the %s lexer', (_name, lexer) => {
  it.each([
    ['if (a) /`/.test(b)', '/`/'],
    ['while (a) /`/.exec(b)', '/`/'],
    ['for (;;) /`/.exec(b)', '/`/'],
    ['for await (const a of b) /`/.exec(a)', '/`/'],
    ['with (a) /`/.exec(b)', '/`/'],
    ['if /* why */ (a) // so\n /`/.test(b)', '/* why */|// so|/`/'],
    ['if (f(a) && (b)) /`/.test(c)', '/`/'],
    ["if (a === ')') /`/.test(b)", "')'|/`/"],
    ['if (/[)]/.test(a)) /`/.test(b)', '/[)]/|/`/'],
    ['if (a) /\\(/.test(b); if (c / 2) d', '/\\(/'],
    ['if (a) /x/.test(b); if (c) /`/.test(d)', '/x/|/`/'],
    ['if (() => { (a }) /`/.test(b)', '/`/'],
    ['if (`${(a)}`) /`/.test(b)', '`${(a)}`|/`/'],
    ['if (`\\`${a})`) /`/.test(b)', '`\\`${a})`|/`/'],
    ['`${() => { if (a) /`/.test(b) }}`', '`${() => { if (a) /`/.test(b) }}`'],
  ])('reads a regex in %s', (code, expected) => {
    expect(tokens(lexer, code).join('|')).toBe(expected);
  });

  it.each([
    'x = (a) / 2 / b',
    'x = f(a) / 2 / b',
    'x = obj.if(a) / 2 / b',
    'x = obj?.for(a) / 2 / b',
    'x = this.#with(a) / 2 / b',
    'x = $if(a) / 2 / b',
    'x = await (a) / 2 / b',
    'if (x = (a) / 2 / b) c',
    'if (a) { b = (c) / 2 / d }',
    'if (a { b) / 2 / c',
    '}) / 2 / b',
    'if (a) b / 2 / c',
  ])('reads divisions in %s', (code) => {
    expect(tokens(lexer, code)).toEqual([]);
  });

  it.each(['\n', '\r', '\r\n', '\u2028', '\u2029'])(
    'ends a // comment at %j',
    (eol) => {
      expect(tokens(lexer, `// it's${eol}f('a');`)).toEqual(["// it's", "'a'"]);
    },
  );

  it.each([
    ['many regexes and divisions', 'if (a) /`/.test(b); c = (d) / 2;\n'],
    ['a line of unclosed regex classes (#2117)', "'[/"],
    ['a line of unclosed regexes', '=/a['],
  ])(
    'reads %s in linear time',
    (_name, unit) => {
      expectScaling((m) => {
        const code = unit.repeat(1_500 * m);
        // Equal text in another string, as when a file is read twice.
        const again = Buffer.from(code).toString();
        return () => [tokens(lexer, code), tokens(lexer, again)];
      });
    },
    SCALING_TIMEOUT_MS,
  );

  it.each([
    ['/[ /a/', '/a/'],
    ['/a[/]b/ /c/', '/a[/]b/'],
    ['/a[[/]/', '/a[[/]/'],
    ['/a]/', '/a]/'],
    ['/\\//', '/\\//'],
    ['/[\\]/]/', '/[\\]/]/'],
    ['/a\\', undefined],
    ['/a\n/', undefined],
    ['/[a\n]/', undefined],
  ])('finds the end of the regex in %j', (code, expected) => {
    expect(tokens(lexer, code)[0]).toBe(expected);
  });

  // The rest of the line looks up what its first regex worked out.
  it('finds each regex on a line that starts with an unclosed one', () => {
    expect(tokens(lexer, 'a = /[ /a/, /b/;\nc = /d/;')).toEqual([
      '/a/',
      '/b/',
      '/d/',
    ]);
  });
});

it('blanks a regex on the line below a comment', () => {
  const list = (re: string) => `[\n  // it is "quoted"\n  ${re},\n];`;
  expect(blankNonCode(list('/["`]/g'))).toContain('/    /g');
});

// JSX text is not code, but the walk from the top reads it as if it were.
it('does not take a division after JSX for a regex', () => {
  const code = "x = <p>y = // z</p>\n/ '/' / 2; f(<p>It's</p>);\n";
  expect(maskJsxText(code)).toContain('f(<p>    </p>)');
});

it('blanks a regex after a head, and nothing after a call', () => {
  expect(blankNonCode('if (a) /`(/.test(b);')).toBe('if (a) /  /.test(b);');
  expect(blankNonCode('while (a) /* ( */ /`/.x')).toBe(
    'while (a)         / /.x',
  );
  expect(blankNonCode("f(a) / 2 / ' '")).toBe("f(a) / 2 / ' '");
});

/** Deterministic PRNG (mulberry32), so a failure reproduces from its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it('both lexers read 3000 seeded programs the same way', () => {
  const parts =
    "if (|while(|for await (|x.if(|(|)|)|)|{|}|${|`|'|a|await |/|/|/x/|/`/|// c\n|\r|/* ( */|;| |\n|[|]|\\".split(
      '|',
    );
  const next = rng(2127);
  for (let n = 0; n < 3000; n += 1) {
    let code = '';
    for (let k = 0; k < 30; k += 1)
      code += parts[Math.floor(next() * parts.length)];
    expect(tokens(skill, code), JSON.stringify(code)).toEqual(
      tokens(engine, code),
    );
  }
});
