/**
 * #1703 item 1: `it.each(table)('title', fn)` and its relatives are test
 * declarations. Unrecognised, their body ran on into the test above, which took
 * the blame for their findings, and they were missing from the denominator.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { StaticLinter, enumerateTests } from '../src/core/static-linter.js';
import { blankStringContent } from '../src/core/string-literals.js';
import { scanVacuity } from '../src/core/vacuity-scanner.js';

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'canary-each-'));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function write(source: string): string {
  const file = join(tmp, 'a.test.ts');
  writeFileSync(file, source, 'utf-8');
  return file;
}
const IMPORT = `import { save } from '../src/save.js';\n`;
const REAL = `it('real', () => { expect(save(1)).toBe(1); });\n`;
const scan = (source: string) => scanVacuity(write(IMPORT + source));
const found = (source: string) =>
  scan(source).findings.map((f) => [f.rule, f.test]);
const names = (source: string) =>
  enumerateTests(blankStringContent(source), source, false).map((t) => t.name);

describe('parameterised declarations (#1703)', () => {
  it.each([
    ['it.each', `it.each([[1, 2]])`],
    ['test.each', `test.each([1, 2])`],
    ['a named table', `it.each(ROWS)`],
    ['an awaited table', `it.each(await rows())`],
    ['a tagged template', 'it.each`\n  a | b\n  ${1} | ${f(")")}\n`'],
    ['a template holding a template', 'it.each`\n  a\n  ${`)(${1}`}\n`'],
    ['it.only.each', `it.only.each([[1]])`],
    ['it.concurrent.each', `it.concurrent.each([[1]])`],
    ['test.concurrent.only.each', `test.concurrent.only.each([[1]])`],
    ['it.for', `it.for([[1, 2]])`],
    ['type arguments', `it.each<[string, () => void]>([['a', f]])`],
    ['a type argument in parens', `it.each<() => (string)>([f])`],
    ['nested type arguments', `it.each<Array<[string]>>([['a']])`],
    ['a multi-line table', `it.each([\n  [1, 2],\n\n  [3, 4],\n])`],
    ['a ) in a string', `it.each([['a)', "('x'"], [')(', '']])`],
    ['a ) in a regex', `it.each([[/\\)\\(/, 1]])`],
    ['a ) in a comment', `it.each([\n  // :) it's\n  [1], /* )( */\n])`],
    ['a statement in a table', `it.each([() => { f(1); g(2); }])`],
    ['a wrapped chain', `it\n  .each([[1]])`],
  ])('%s is a test of its own', (_form, head) => {
    const result = scan(
      REAL + `${head}('row %s', () => {\n  expect(1).toBe(1);\n});\n`,
    );
    expect(result.checked).toBe(2);
    expect(result.findings.map((f) => [f.rule, f.test])).toContainEqual([
      'VAC-001',
      'row %s',
    ]);
    expect(result.findings.filter((f) => f.test === 'real')).toEqual([]);
  });

  it('counts a file whose only test is parameterised', () => {
    const result = scan(
      `it.each([[1, 2]])('adds %s', (a, b) => { expect(save(a)).toBe(b); });\n`,
    );
    expect(result.checked).toBe(1);
    expect(result.findings).toEqual([]);
  });

  it('counts tests inside describe.each once each, and not the suite', () => {
    expect(
      names(
        `describe.each([[1], [2]])('suite %s', (n) => {\n  it('a', () => {});\n  it.each([[1]])('b', () => {});\n});\n`,
      ),
    ).toEqual(['a', 'b']);
  });

  it('a table past 2,000 characters does not hide a skipped test', () => {
    const rows = '  [1, 2],\n'.repeat(400);
    const result = scan(
      REAL + `it.skip.each([\n${rows}])('parked', () => {});\n`,
    );
    expect(result.checked).toBe(1);
    expect((result.skipped ?? []).map((s) => s.name).join()).toContain(
      '(parked',
    );
  });

  it('reads nothing from a comment, a string or a table value', () => {
    expect(
      names(
        [
          `// it.each([[1]])('line', () => {});`,
          `/*\n it.each([[1]])('block', () => {});\n*/`,
          "const s = `\nit.each([[1]])('string', () => {});\n`;",
          "// it.each`a`('comment', () => {});",
          `it.each([ it('value') ])('real', () => {});`,
        ].join('\n'),
      ),
    ).toEqual(['real']);
  });

  it('ends a parameterised test where the next test begins', () => {
    expect(names(`it.each([[1]])('a', f);\nit('b', f);\n`)).toEqual(['a', 'b']);
    expect(names(`('x');\nit.each([[1]]`)).toEqual([]); // cut off mid-table
  });

  it('needs a call and a title after the table', () => {
    expect(
      names(
        `const each = it.each([[1]]);\nit.each([[1]]\nit.each\`a\nf('x', 1);\n`,
      ),
    ).toEqual([]);
  });

  it('a title that mentions .skip does not skip the test', () => {
    expect(scan('it(`${a.skip}`, () => { save(1); });\n').checked).toBe(1);
  });

  it('LINT-006 names the parameterised test, not the one above it', () => {
    const file = write(
      `it('empty', () => { f(); });\nit.each([[1]])('row', () => { expect(f()).toBe(1); });\n`,
    );
    expect(
      new StaticLinter()
        .lint(file)
        .filter((f) => f.rule === 'LINT-006')
        .map((f) => f.line),
    ).toEqual([1]);
  });

  it('reads an @covers annotation above a multi-line table', () => {
    const at = (symbol: string) =>
      `// @covers ${symbol}\nit.each([\n  [1, 2],\n  [3, 4],\n])('row', (a) => {\n  expect(save(a)).toBe(1);\n});\n`;
    expect(found(at('save'))).toEqual([]);
    expect(found(at('load'))).toEqual([['VAC-002', 'row']]);
  });
});

describe('a table that carries the target (#1703)', () => {
  const body = (params: string, call: string) =>
    `('row', (${params}) => {\n  expect(${call}).toBe(1);\n});\n`;

  it.each([
    ['it.each columns', `it.each([['a', save]])`, '_n, fn', 'fn(1)'],
    ['it.for rows', `it.for([['a', save]])`, '[_n, fn]', 'fn(1)'],
    ['it.for objects', `it.for([{ fn: save }])`, '{ fn }', 'fn(1)'],
    [
      'type arguments',
      `it.each<[string, () => void]>([['a', save]])`,
      '_n, fn',
      'fn(1)',
    ],
    ['a tagged template', 'it.each`\n  fn\n  ${save}\n`', '{ fn }', 'fn(1)'],
  ])('%s: the parameter invokes it', (_n, head, params, call) => {
    expect(found(head + body(params, call))).toEqual([]);
  });

  it("the test context of it.for is not the row's target", () => {
    const head = `it.for([['a', save]])`;
    expect(found(head + body('[n], { expect }', 'other(n)'))).toEqual([
      ['VAC-002', 'row'],
    ]);
    expect(
      found(
        `it.for([{ fn: save }])('row', ({ fn }, { expect }) => {\n  fn(1);\n  expect(other()).toBeNull();\n});\n`,
      ),
    ).toEqual([['VAC-003', 'row']]);
  });
});
