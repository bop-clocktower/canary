/**
 * #1565: template state was read from scratch on every line, so a template
 * spanning lines turned its text into code and the code after it into text.
 * The type-only detector then proved a module with a runtime call type-only.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { attributeLines } from '../src/guardian/diff-coverage/lexical/continuation.js';
import { stripComments } from '../src/guardian/diff-coverage/lexical/comments.js';
import { isTypeOnlyModule } from '../src/guardian/diff-coverage/type-only.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

let root: string;

function typeOnly(body: string): boolean {
  writeFileSync(join(root, 'src/types.ts'), body, 'utf-8');
  return isTypeOnlyModule('src/types.ts', root);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canary-template-state-'));
  mkdirSync(join(root, 'src'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('type-only detector: a template cannot hide a runtime call (#1565)', () => {
  it.each([
    [
      'a comment opener in the template body',
      "export type A = `\n/* `; register('x'); /*\n*/\n",
    ],
    [
      'a template nested in a hole',
      "export type A = `${`\n/* `}`; register('x'); /*\n*/\n",
    ],
    [
      'a string continued over a line break',
      "export type A = 'a\\\n/* '; register('x'); /*\n*/\n",
    ],
    [
      'erasable-looking text in the body',
      "export type A = `\nexport type B = `; register('x');\n",
    ],
  ])('%s', (_name, body) => {
    expect(typeOnly(body)).toBe(false);
  });

  it.each([
    ['one line', 'export type A = `a-${string}`;\n'],
    ['nested', "export type A = `a-${`b-${string}` | '}'}`;\n"],
  ])('a template type stays type-only: %s', (_name, body) => {
    expect(typeOnly(body)).toBe(true);
  });

  it('a side-effect import before a bound one on its line is runtime', () => {
    expect(typeOnly("import './x'; import { B } from './b';\n")).toBe(false);
  });
});

describe('stripComments: template state carries across lines (#1565)', () => {
  it.each([
    ['comment openers in the body', 'const t = `\n/* a\n// b\n`;\nrun();'],
    [
      'a nested template',
      'const t = `${xs.map((x) => `\n/* ${x}`)}\n/*`;\nz();',
    ],
    ['braces in a hole', 'const t = `${f({ a: {} })}\n/* a`;\nrun();'],
    ['an escaped backtick', 'const t = `\\`\n/* a`;\nrun();'],
    ['an escaped hole', 'const t = `\\${\n/* a`;\nrun();'],
  ])('%s: the text is kept', (_name, source) => {
    expect(stripComments(source)).toBe(source);
  });

  it.each([
    [
      'after the template closes',
      '`\na`; /* b\nc */ run();',
      '`\na`; \n run();',
    ],
    ['inside a hole', '`\n${a /* b */}`;', '`\n${a }`;'],
  ])('a real comment is still stripped %s', (_name, source, expected) => {
    expect(stripComments(source)).toBe(expected);
  });
});

/**
 * Where a backtick may have been misread, template text and code may be
 * swapped from there on, so a `/*` must close on its line to count.
 */
describe('stripComments: a doubtful backtick hides no later line (#1565)', () => {
  const REST = 'const g = `src/*.ts`;\nrun();\nconst h = `lib/*/a`;';

  it.each([
    ['a regex holding a backtick', 'const q = /`/;'],
    ['a backtick after a regex holding a quote', "const q = /'/; f(`a`);"],
    ['an apostrophe in JSX text', "<p>don't {`a"],
    ['a division on its own line after a string', "x = 'a'\n/ b + '`' / c;"],
    ['a comment read as code after a wrong guess', 'i++ / 2 // a ` b'],
    ['a block comment kept as code', 'const r = /a/; /* one\ntwo `a */'],
    ['a stray backtick, seen only at the end', '<p>press ` now</p>'],
  ])('%s', (_name, head) => {
    const lines = stripComments(`${head}\n${REST}`).split('\n');
    expect(lines.slice(-3).every((line) => line.trim() !== '')).toBe(true);
  });
});

describe('stripComments: a certain regex leaves later comments alone (#1565)', () => {
  it.each([
    ['on the line of its opener', "f(/['`]/, 1);"],
    ['on its own line', "const q =\n  /['`]/;"],
    ['twice on a line', "s.replace(/'/g, `a`).replace(/`/g, '');"],
  ])('%s', (_name, head) => {
    const source = `${head}\n/* one\ntwo */\nrun();`;
    expect(stripComments(source)).toBe(`${head}\n\n\nrun();`);
  });
});

describe('a quoted `*/` before a `/*` in a template (#1553)', () => {
  it('does not hide the changed line after the template', () => {
    const source =
      'const t = `\n"*/" /* x\n`;\nrun(\n  a);\n// */\nconst g = 1;';
    expect(stripComments(source)).toBe(source.replace('// */', ''));
    expect(attributeLines([5], new Set([1, 4, 7]), source)?.get(5)).toBe(4);
  });
});

describe('continuation lexer: holes are code, template text is not (#1565)', () => {
  it('groups the statement after a multi-line template with a nested one', () => {
    const source = [
      'const t = `${xs.map((x) => `',
      '  ( ${x}`)}',
      '`;',
      'const value =',
      '  compute(t);',
    ].join('\n');
    expect(attributeLines([4], new Set([1, 5]), source)?.get(4)).toBe(5);
  });
});

describe('type-only scan cost (#1565)', () => {
  it.each([
    ['empty statements', ';', 2000],
    ['spaced empty statements', '; ', 2000],
    ['stray commas', ';,', 2000],
    ['imports', "import a from 'a';", 250],
  ])(
    'is linear in a run of %s',
    (_name, unit, n) => {
      expectScaling((m) => {
        const body = `export type A = x;${unit.repeat(n * m)}\n`;
        const path = `src/${m}.types.ts`;
        writeFileSync(join(root, path), body, 'utf-8');
        expect(isTypeOnlyModule(path, root)).toBe(true);
        return () => isTypeOnlyModule(path, root);
      });
    },
    SCALING_TIMEOUT_MS,
  );
});
