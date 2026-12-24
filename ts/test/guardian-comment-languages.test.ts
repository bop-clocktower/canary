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
    ['a.php', ['$s = "', '// b', '";']],
    ['a.php', ['$s = <<<EOT', '// b', 'EOT;']],
    ['a.cs', ['var s = @"', '// b', '";']],
    ['A.JAVA', ['String s = """', '// b', '""";']],
  ])('%s: a string it cannot follow strips nothing', (path, source) => {
    expect(owners(path, source, [1])).toEqual({ 1: 1, 2: 1, 3: 1 });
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
