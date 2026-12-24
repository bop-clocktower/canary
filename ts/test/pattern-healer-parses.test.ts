/**
 * #2121: a healed file must still parse. The healer edits one line at a time,
 * so it may replace a sleep only when the whole statement is on that line and
 * nothing around it needs it. Every healed file here goes through a real
 * parser: the TypeScript compiler, or `python3`'s `ast`.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PatternHealer, type HealResult } from '../src/core/pattern-healer.js';

let tmp: string;
const healer = new PatternHealer();

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'canary-heal-parses-'));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function heal(name: string, source: string): HealResult {
  const file = join(tmp, name);
  writeFileSync(file, source, 'utf-8');
  return healer.heal(file);
}

function tsErrors(source: string, file: string): string[] {
  const { diagnostics } = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      jsx: ts.JsxEmit.Preserve,
    },
  });
  return (diagnostics ?? []).map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, ' '),
  );
}

function pyErrors(source: string): string[] {
  const r = spawnSync(
    'python3',
    ['-I', '-c', 'import ast,sys; ast.parse(sys.stdin.read())'],
    { input: source, encoding: 'utf-8' },
  );
  if (r.error) throw r.error;
  return r.status === 0 ? [] : [r.stderr];
}

const hasPython = !spawnSync('python3', ['--version']).error;

/** `body` inside an async test, where `await` is legal. */
const inTest = (body: string) =>
  `test('x', async ({ page }) => {\n${body}\n});\n`;

describe('JS/TS: a wait stays when its line is not the whole statement (#2121)', () => {
  it.each([
    ['a ) in a line comment', '  await page.waitForTimeout( // x)\n    5);'],
    ['a ) in a block comment', '  await page.waitForTimeout(5 /* x)\n  */);'],
    ['a ) in a template', '  await page.waitForTimeout(`a)\n`.length);'],
    [
      'the ) of a nested call',
      '  await page.waitForTimeout(Math.max(1, 2)\n  );',
    ],
    ['a chained call', '  page.waitForTimeout(5)\n    .then(() => done());'],
    ['a braceless if body', '  if (slow)\n    await page.waitForTimeout(5);'],
    [
      'a braceless if body with a call',
      '  if (f(1))\n    page.waitForTimeout(5);',
    ],
    [
      'a braceless for body',
      '  for (const a of b)\n    page.waitForTimeout(5);',
    ],
    [
      'a braceless else body',
      '  if (a) b();\n  else\n    page.waitForTimeout(5);',
    ],
    ['an arrow body', '  const f = () =>\n    page.waitForTimeout(5);'],
    ['an initializer', '  const p =\n    page.waitForTimeout(5);'],
    ['an await on the line above', '  await\n  page.waitForTimeout(5);'],
    ['a template substitution', '  f(`${\n    page.waitForTimeout(5)\n  }`);'],
    [
      'the only separator before a ( line',
      '  foo()\n  page.waitForTimeout(5);\n  (0, bar)();',
    ],
    [
      'the only separator before a regex line',
      '  foo()\n  page.waitForTimeout(5);\n  /re/g;',
    ],
  ])('%s', (_name, body) => {
    const source = inTest(body);
    expect(tsErrors(source, 'a.ts')).toEqual([]);
    const result = heal('stay.spec.ts', source);
    expect(result.changes).toEqual([]);
    expect(result.patched_content).toBe(source);
    expect(result.skipped).toEqual([
      expect.stringContaining('page.waitForTimeout(...)'),
    ]);
    expect(result.unhealed).toBe(1);
  });

  it.each([
    ['a comment that closes', '  await page.waitForTimeout(5 /* ms */);'],
    ['a ) in a string', "  await page.waitForTimeout(T['a']);"],
    ['no semicolons', '  foo()\n  await page.waitForTimeout(5)\n  bar()'],
    ['after a block', '  if (a) {\n  }\n  await page.waitForTimeout(5);'],
    ['above a ( line', '  foo();\n  page.waitForTimeout(5);\n  (0, bar)();'],
    ['after i++', '  i++\n  await page.waitForTimeout(5)\n  bar()'],
    ['a line comment above', '  // if (x)\n  await page.waitForTimeout(5);'],
    [
      'a case clause',
      "  switch (a) {\n    case 'b':\n      page.waitForTimeout(5);\n  }",
    ],
    ['the only statement', '  await page.waitForTimeout(5);'],
  ])('still heals: %s', (_name, body) => {
    const source = inTest(body);
    expect(tsErrors(source, 'a.ts')).toEqual([]);
    const result = heal('heals.spec.ts', source);
    expect(result.changes.map((c) => c.rule)).toEqual(['HEAL-002']);
    expect(result.skipped).toEqual([]);
    expect(tsErrors(result.patched_content, 'a.ts')).toEqual([]);
  });

  it.each([
    'a = b +',
    'a = b ||',
    'a = b ?',
    'a = b ? c :',
    ...['do', 'typeof', 'void', 'delete', 'new', 'a in', 'a instanceof'],
  ])('leaves a wait that the line above still needs: %s', (above) => {
    const source = inTest(`  ${above}\n  page.waitForTimeout(5);`);
    expect(heal('needs.spec.ts', source).patched_content).toBe(source);
  });

  it('heals the wait below one it had to leave', () => {
    const source = inTest(
      '  if (a)\n    page.waitForTimeout(1);\n  page.waitForTimeout(2);',
    );
    const result = heal('below.spec.ts', source);
    expect(result.changes.map((c) => c.line)).toEqual([4]);
    expect(result.skipped).toEqual([expect.stringContaining('spec.ts:3:')]);
  });

  it('leaves the last wait before a { line, which TypeScript would join', () => {
    const source = inTest('  (a)\n  page.waitForTimeout(5);\n  {}');
    expect(heal('brace.spec.ts', source).changes).toEqual([]);
  });

  it('leaves fixture text in a template alone', () => {
    const source = 'const s = `\npage.waitForTimeout(5);\n`;\n';
    const result = heal('data.spec.ts', source);
    expect(result.patched_content).toBe(source);
  });

  it('a trailing comment after a complete call is left and named', () => {
    const result = heal(
      'trail.spec.ts',
      inTest('  await page.waitForTimeout(5); // settle (UI)'),
    );
    expect(result.changes).toEqual([]);
    expect(result.skipped).toHaveLength(1);
  });

  it('a paren in a regex argument does not make a call span lines', () => {
    const { skipped } = heal(
      're.spec.ts',
      inTest('  await page.waitForTimeout(f(/\\(/));'),
    );
    expect(skipped).toEqual([expect.stringContaining('shares its line')]);
  });

  it('writes a // comment for a time.sleep in a JS file', () => {
    const result = heal('sleep.spec.js', inTest('  time.sleep(5)'));
    expect(result.changes.map((c) => c.rule)).toEqual(['HEAL-001']);
    expect(tsErrors(result.patched_content, 'a.js')).toEqual([]);
  });
});

// `runIf` reports a skip when python3 is missing, rather than passing.
describe.runIf(hasPython)('Python: the healed file parses (#2121)', () => {
  it.each([
    ['a ) in a comment', 'time.sleep( # x)\n    5)\n'],
    ['the ) of a nested call', 'time.sleep(max(1, 2)\n)\n'],
    ['an operand', 'x = (a or\ntime.sleep(5)\n)\n'],
    ['a middle operand', 'x = (a or\ntime.sleep(5)\nor b)\n'],
    ['an operand after an operator', 'x = (1 +\ntime.sleep(5)\n)\n'],
    ['an argument', 'x = f(\n    time.sleep(5)\n)\n'],
    ['a dict value', 'x = {"a":\ntime.sleep(5)\n}\n'],
    ['the left of an operator', 'x = [lambda:\ntime.sleep(5)\n+ 1]\n'],
    ['a backslash continuation', 'x = \\\ntime.sleep(5)\n'],
    ['a ) in a triple-quoted string', 'time.sleep(len("""a)\n"""))\n'],
  ])('leaves and names %s', (_name, source) => {
    expect(pyErrors(source)).toEqual([]);
    const result = heal('test_stay.py', source);
    expect(result.patched_content).toBe(source);
    expect(result.skipped).toEqual([
      expect.stringContaining('time.sleep(...)'),
    ]);
  });

  it.each([
    ['the only statement', 'def test_a():\n    time.sleep(1)\n', 1],
    [
      'only sleeps',
      'def test_a():\n    time.sleep(1)\n    time.sleep(2)\n\nx = 1\n',
      2,
    ],
    [
      'a try body',
      'try:\n    time.sleep(1)  \n    # why\nexcept E:\n    time.sleep(2)\n',
      2,
    ],
    ['one sleep, then spaces', 'def test_a():\n    time.sleep(1)\n    ', 1],
    ['CRLF', 'def test_a():\r\n    time.sleep(1)\r\n', 1],
  ])('keeps a block of %s non-empty', (_name, source, healed) => {
    const result = heal('test_block.py', source);
    expect(result.changes).toHaveLength(healed);
    expect(result.patched_content).toContain('pass  # TODO(canary)');
    expect(result.changes.at(-1)?.after).toContain('pass  # TODO(canary)');
    expect(pyErrors(result.patched_content)).toEqual([]);
  });

  it('adds no pass where the block has another statement', () => {
    const source =
      'def test_a():\n    time.sleep(1)\n    assert f"{a:>3}"\n    time.sleep(2)\n';
    const result = heal('test_more.py', source);
    expect(result.changes).toHaveLength(2);
    expect(result.patched_content).not.toContain('pass');
    expect(pyErrors(result.patched_content)).toEqual([]);
  });

  it('writes a # comment for a page.waitForTimeout in a Python file', () => {
    const result = heal('test_pw.py', 'page.waitForTimeout(5)\nx = 1\n');
    expect(result.changes.map((c) => c.rule)).toEqual(['HEAL-002']);
    expect(pyErrors(result.patched_content)).toEqual([]);
  });
});
