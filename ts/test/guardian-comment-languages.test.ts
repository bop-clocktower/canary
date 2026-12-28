/**
 * #2119 — the guardian read every source file by JavaScript's comment rules. A
 * `/*` in a Python `#` comment blanked the rest of the file, and a changed line
 * without its own coverage record was then dropped instead of being scored by
 * its statement: untested code reported as nothing to test.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { attributeLines } from '../src/guardian/diff-coverage/lexical/continuation.js';
import { rewritePython } from '../src/guardian/diff-coverage/lexical/python.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

let tmp: string;
beforeEach(() => {
  tmp = mkTmp();
});
afterEach(() => rmTmp(tmp));

/** Changed lines of `source` -> the line that scores each, as a plain object. */
function owners(path: string, source: string[], measured: number[]) {
  const all = source.map((_, i) => i + 1);
  const at = attributeLines(all, new Set(measured), source.join('\n'), path);
  return Object.fromEntries(at!);
}

describe('pr-check on a Python project (#2119)', () => {
  const SOURCE = [
    '# reads src/*.py', // 1
    'def total(a, b):', // 2
    '    return (', // 3
    '        a // 2', // 4
    '        + b', // 5
    '    )', // 6
  ];
  const DIFF = [
    'diff --git a/pkg/total.py b/pkg/total.py',
    'index 1111111..2222222 100644',
    '--- a/pkg/total.py',
    '+++ b/pkg/total.py',
    '@@ -5 +5 @@',
    '-        + a',
    '+        + b',
    '',
  ].join('\n');

  const lcov = 'SF:pkg/total.py\nDA:2,1\nDA:3,0\nend_of_record\n';
  const cobertura =
    '<?xml version="1.0"?><coverage><packages><package><classes>' +
    '<class filename="pkg/total.py"><lines><line number="2" hits="1"/>' +
    '<line number="3" hits="0"/></lines></class>' +
    '</classes></package></packages></coverage>';

  it.each([
    ['lcov.info', lcov],
    ['coverage.xml', cobertura],
  ])('%s: an untested continuation line is reported', async (name, report) => {
    mkdirSync(join(tmp, 'pkg'));
    writeFileSync(join(tmp, 'pkg/total.py'), SOURCE.join('\n'));
    writeFileSync(join(tmp, name), report);
    const args = ['pr-check', '--diff', '-', '--coverage', name];
    const res = await invokeGuardian([...args, '--format', 'json'], {
      input: DIFF,
      cwd: tmp,
    });
    const { coverage, findings } = JSON.parse(res.stdout);
    expect(coverage).toMatchObject({ unitsMatched: 1, unitsNonCoverable: 0 });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      path: 'pkg/total.py',
      fidelity: 'coverage-verified',
    });
  });
});

describe('Python source is read by Python rules', () => {
  /** Two statements after `head`; the second one continues on its next line. */
  const after = (...head: string[]) => {
    const n = head.length;
    const got = owners(
      'a.py',
      [...head, 'x = 1', 'y = (x', '  + 1)'],
      [n + 1, n + 2],
    );
    expect(got[n + 3]).toBe(n + 2);
    return got;
  };

  it.each([
    ['a glob in a comment', '# see src/*.py'],
    ['a glob in a string', "p = 'src/*.py'"],
    ['a glob after an f-string field', `p = f"{d['k']}/*.py"`],
    ['an apostrophe in a comment', "# don't read src/*.py"],
    ['floor division before a quote', 'h = n // 2; q = "it\'s /*"'],
    ['a hash and a quote in a string', `p = "# ' /*"`],
    ['a raw string ending in a backslash pair', `p = r'\\\\' # /*`],
  ])('%s hides nothing after it', (_, line) => {
    after(line);
  });

  it.each([
    ['floor division', 'y = (a // b)\n', 'y = (a ++ b);\n'],
    ['a nested f-string', `f"{d['k']}" # c`, 'fssssssss '],
    ['a quote in a string', '"""a`"b"""', 'ssss'],
    ['a blank and a comment line', 'a\n\n# c\nb', 'a;\n\n\nb'],
  ])('rewrites %s', (_, source, expected) => {
    expect(rewritePython(source)?.replace(/`/g, '')).toBe(expected);
  });

  it('a comment line inside a statement is not code', () => {
    const got = owners('a.py', ['x = [', '  # note', '  1,', ']'], [1]);
    expect(got).toEqual({ 1: 1, 3: 1, 4: 1 });
  });

  it('a line of a triple-quoted string belongs to its statement', () => {
    const sql = ['Q = """', 'select # /* a', "  it's { from b", '"""'];
    expect(owners('a.py', sql, [1])).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
  });

  it("a block's first statement does not take its header's hits", () => {
    const source = [
      'if a[1:',
      '     2]:',
      '  f(',
      '    1)',
      'else:',
      '  g()',
      'finally:',
      '  h()',
    ];
    const got = owners('a.py', source, [1, 3, 6, 8]);
    const lines = { 1: 1, 2: 1, 3: 3, 4: 3, 5: 6, 6: 6, 7: 8, 8: 8 };
    expect(got).toEqual(lines);
  });

  it.each(['return', 'from m import *', 'x: ...', 'yield'])(
    'a line end ends the statement: %s',
    (line) => {
      const got = owners('a.py', [line, 'y = (', '  1)'], [1, 2]);
      expect(got).toEqual({ 1: 1, 2: 2, 3: 2 });
    },
  );

  it('a backslash continues the statement', () => {
    const got = owners('a.py', ['x = "a" \\', '  "b" \\', '  % c'], [1]);
    expect(got).toEqual({ 1: 1, 2: 1, 3: 1 });
  });

  it('every line of a set or dict literal belongs to its statement', () => {
    const set = ['ok = x in {', '  1,', '  2', '}'];
    expect(owners('a.py', set, [1])).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
  });

  it.each([['"""One line."""'], ['r"""One\\d."""  # note'], ["'plain'"]])(
    'a docstring is not coverable: %s',
    (doc) => {
      const got = owners(
        'a.py',
        ['def f():', `  ${doc}`, '  return 1'],
        [1, 3],
      );
      expect(got).toEqual({ 1: 1, 3: 3 });
    },
  );

  it('a multi-line docstring, of a module or a function, is not coverable', () => {
    const doc = ['"""Mod.', 'text /*', '"""'];
    const got = owners('a.py', [...doc, 'def f():', ...doc, '  g()'], [4, 8]);
    expect(got).toEqual({ 4: 4, 8: 8 });
  });

  it('an unclosed quote strips nothing, so every later line counts', () => {
    const got = owners('a.py', ['x = 1', 's = """', '# a', 'b'], [1]);
    expect(got).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
  });

  it(
    'stays linear in the number of literals',
    () => {
      expectScaling((n) => {
        const text = 'def f():\n  "doc"\n  x = "a" # b\n'.repeat(n * 500);
        return () => rewritePython(text);
      });
    },
    SCALING_TIMEOUT_MS,
  );
});

describe('a statement opened after another one on the same line', () => {
  const both = ['a.py', 'a.ts'];

  it.each(both)('%s: its lines are not hidden', (path) => {
    const call = ['a = 1; b = m.f(a,', '  x,', '  c)', 'd = 2'];
    const lines = { 1: 1, 2: 1, 3: 1, 4: 4 };
    expect(owners(path, call, [1, 4])).toEqual(lines);
  });

  it('a.py: nor below a bracket in a comment, or a `//`', () => {
    const comment = ['a = 1; b = m.f(a,', '  # c )', '  x,', '  c)'];
    expect(owners('a.py', comment, [1])).toEqual({ 1: 1, 3: 1, 4: 1 });
    const floor = ["a = 1; b = 'x' // 2 + f(", '  c)'];
    expect(owners('a.py', floor, [1])).toEqual({ 1: 1, 2: 1 });
  });

  it.each([
    ['a trailing operator', ['a(); b = x +', '  y;']],
    ['a leading operator', ['a(); b = x', '  .y();']],
    ['a template', ['a(); b = `;', '  y`;']],
    ['a call after a block', ['if (a) { b(); } else c(', '  y);']],
  ])('a.ts: %s', (_, source) => {
    expect(owners('a.ts', source, [1])).toEqual({ 1: 1, 2: 1 });
  });

  it('is scored by its own record, not by the first statement', () => {
    const source = ['a(', '  1); b(', '  2);'];
    expect(owners('a.ts', source, [1, 2])).toEqual({ 1: 1, 2: 2, 3: 2 });
  });

  it('ends where it ends', () => {
    const source = ['a(); b(', '  2);', 'type T = 1;'];
    expect(owners('a.ts', source, [1])).toEqual({ 1: 1, 2: 1 });
  });

  // The callback never ran, so its record decides, not the opening line's.
  it.each([
    ['a.ts', 'const { a } = f('],
    ['a.ts', 'if (x) { a(); } else f('],
    ['a.ts', 'a(); f('],
    ['a.py', 'a = 1; b = f('],
    ['a.rs', 'let S { a } = f('],
    ['a.php', 'if ($x) { a(); } f('],
  ])('%s: `%s` leaves a callback in it its own record', (path, first) => {
    const source = [first, '  k,', '  g([', '    h(),', '    i(),', '  ]))'];
    const lines = { 1: 1, 2: 1, 3: 3, 4: 3, 5: 3, 6: 3 };
    expect(owners(path, source, [1, 3])).toEqual(lines);
    // Only the first record below takes over, as in any other statement.
    expect(owners(path, source, [1, 3, 4])).toEqual({ ...lines, 4: 4 });
  });

  it('a record on the line that ends a block in it counts too', () => {
    const source = [
      'a(); f(() => {',
      '  b();',
      '}, () => g(',
      '  c,',
      '  d));',
    ];
    const lines = { 1: 1, 2: 2, 3: 3, 4: 3, 5: 3 };
    expect(owners('a.ts', source, [1, 2, 3])).toEqual(lines);
    const next = { ...lines, 5: 5 };
    expect(owners('a.ts', source, [1, 2, 3, 5])).toEqual(next);
  });

  it('a second one on the way does not lose the wait for a record', () => {
    const chain = [
      'if (a) {', // 1
      '} else if (', // 2
      '  b', // 3
      ') {', // 4
      '} else if (c) {', // 5
      '} else if (d) {', // 6
      '} else if (e) {', // 7
      '}', // 8
    ];
    const got = owners('a.ts', chain, [1, 6]);
    expect(got).toMatchObject({ 3: 6, 5: 6, 6: 6, 7: 6, 8: 6 });
  });

  it('without a record of its own it takes the next one, else the last', () => {
    const source = ['a(', '  b); f(', '  c,', '  d,', '  e);'];
    const at = (...m: number[]) => owners('a.ts', source, m);
    expect(at(1, 4)).toEqual({ 1: 1, 2: 1, 3: 4, 4: 4, 5: 4 });
    expect(at(1)).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 });
  });

  it.each(['a(); b();', 'if (a) {}'])('nothing goes on after %s', (line) => {
    expect(owners('a.ts', [line, '+c;'], [1])).toEqual({ 1: 1 });
  });

  it('a statement without a `;` at its end lends its record to no other', () => {
    expect(owners('a.ts', ['a(); b()', 'type T = 1;'], [1])).toEqual({ 1: 1 });
  });

  it('a label after it opens nothing', () => {
    const source = ['a(); case 2:', 'b(', '  3);'];
    expect(owners('a.ts', source, [1, 2])).toEqual({ 1: 1, 2: 2, 3: 2 });
  });
});

describe('C-style languages: a dropped line must look like a comment', () => {
  it('a PHP `#` comment with a glob hides nothing', () => {
    const php = ['<?php', '# see src/*.php', '$a = 1;', '$b = $a', '  + 1;'];
    expect(owners('a.php', php, [3, 4])).toMatchObject({ 5: 4 });
  });

  it('real comments are not coverable', () => {
    const go = ['x := 1', '// a', '/*', ' * b', ' */', 'y := 2'];
    expect(owners('a.go', go, [1, 6])).toEqual({ 1: 1, 6: 6 });
  });

  it('a line only one of the two JavaScript readings keeps still counts', () => {
    const vue = ['t = `', '/* a', '`;', 'run();'];
    expect(owners('a.vue', vue, [1])).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
  });

  it.each([
    ['a.php', ['$s = "', 'b', '";']],
    ['a.php', ['$s = <<<EOT', '# b', 'EOT;']],
    ['a.cs', ['var s = @"', 'b', '";']],
    ['A.JAVA', ['String s = """', '* b', '""";']],
  ])('%s: a string it cannot follow hides no code', (path, source) => {
    expect(owners(path, source, [1])).toEqual({ 1: 1, 2: 1, 3: 1 });
  });

  // A lifetime, or an apostrophe in text, leaves a quote open.
  it.each([
    ['a.rs', "fn f<'a>() {"],
    ['a.php', '$s = <<<EOT'],
  ])('%s: a comment is still one where a quote stays open', (path, first) => {
    const source = [first, '// it', '/** a', ' * b', ' */', '* c = 1;', 'd();'];
    expect(owners(path, source, [1])).toEqual({ 1: 1, 6: 1, 7: 1 });
  });

  it('code after a comment on its line counts where a quote stays open', () => {
    const source = ["fn f<'a>() {", '/* b */ c();'];
    expect(owners('a.rs', source, [1])).toEqual({ 1: 1, 2: 1 });
  });

  it('a `*` line counts unless the start of a line opened the block', () => {
    const php = ['a();', '# src/*', '$x = $a', '  * $b;', 'c();'];
    expect(owners('a.php', php, [1])).toMatchObject({ 3: 1, 4: 1, 5: 1 });
  });

  it.each(['a.java', 'a.kt', 'a.go', 'a.cs', 'a.swift', 'a.dart', 'a.c'])(
    '%s: the body of a block comment needs no `*`',
    (path) => {
      const text = ['a("R");', '/*/', 'text', '', 'more */', '/* c */', 'b();'];
      expect(owners(path, text, [1, 7])).toEqual({ 1: 1, 7: 7 });
    },
  );

  it.each([
    ['a.java', 's = """ "a""" + b;'],
    ['a.kt', 'val s = """ "a""" + b'],
    ['a.dart', "s = ''' 'a''' + b;"],
    ['a.swift', 'let s = #""#'],
    ['a.cs', 'var s = @"";'],
    ['a.go', 's := `\\`; t := `'],
    ['a.go', 's := `${'],
    ['a.cpp', 's = R"()";'],
    ['a.c', 's = "a \\\n/* b";'],
    ['a.rs', 'let s = "";'],
    ['a.php', '$s = "";'],
  ])('%s: it does where a string may hold such a line: %s', (path, text) => {
    const source = ['a();', ...text.split('\n'), '/*', 'x();', '*/'];
    const at = source.indexOf('x();') + 1;
    expect(owners(path, source, [1])[at]).toBe(1);
  });
});

it('the extension is matched in any case', () => {
  expect(owners('A.TS', ['a();', '// b', 'c();'], [1, 3])).toEqual({
    1: 1,
    3: 3,
  });
});

describe('any other language: nothing is stripped', () => {
  it('a line is scored by the record above it, not by its grouping', () => {
    const source = ['x = 1 # a,', 'y = 2 # b,', 'z'];
    expect(owners('a.rb', source, [1, 2])).toEqual({ 1: 1, 2: 2, 3: 2 });
  });

  it.each([
    ['a glob in a comment', '# src/*.rb'],
    ['a bracket in a comment', '// it ('],
  ])('a line above the first record takes the one below: %s', (_, line) => {
    expect(owners('a.x', [line, 'x = [', ' 1]'], [3])[2]).toBe(3);
  });

  it.each(['a.rb', 'a.sh', 'a.lua', 'a.ex', 'Rakefile'])('%s', (path) => {
    const source = ['x = 1', '# src/*.rb', 'y = 2', '', 'z = 3'];
    expect(owners(path, source, [1])).toEqual({ 1: 1, 2: 1, 3: 1, 5: 1 });
  });
});
