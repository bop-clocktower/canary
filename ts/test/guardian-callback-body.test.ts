/**
 * #2130: a callback that never ran inside a call that did. Coverage records the
 * body of an arrow function on the line it starts on, and nothing for the lines
 * after that one. They took the hits of the call, so they read as covered.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { attributeLines } from '../src/guardian/diff-coverage/lexical/continuation.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

/** The line that scores each line of `source`, in order; 0: not coverable. */
function owners(source: string[], measured: number[], path = 'a.ts') {
  const all = source.map((_, i) => i + 1);
  const at = attributeLines(all, new Set(measured), source.join('\n'), path)!;
  return all.map((ln) => at.get(ln) ?? 0);
}

describe('pr-check on an untested callback in a covered call', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkTmp();
  });
  afterEach(() => rmTmp(tmp));

  const SOURCE = [
    'export function f(k: string) {', // 1
    '  const a = score(', // 2
    '    runs((i) => [', // 3
    '      clean(k),', // 4
    '      clean(k + i),', // 5
    '    ]),', // 6
    '    k,', // 7
    '  );', // 8
    '  return a;', // 9
    '}', // 10
  ];

  it.each([
    [5, 1],
    [7, 0],
  ])('a change to line %i gives %i finding(s)', async (line, count) => {
    mkdirSync(join(tmp, 'src'));
    writeFileSync(join(tmp, 'src/f.ts'), SOURCE.join('\n'));
    const lcov = 'SF:src/f.ts\nDA:2,1\nDA:3,0\nDA:9,1\nend_of_record\n';
    writeFileSync(join(tmp, 'lcov.info'), lcov);
    const diff = [
      'diff --git a/src/f.ts b/src/f.ts',
      'index 1111111..2222222 100644',
      '--- a/src/f.ts',
      '+++ b/src/f.ts',
      `@@ -${line - 1},0 +${line} @@`,
      `+${SOURCE[line - 1]}`,
      '',
    ].join('\n');
    const args = ['pr-check', '--diff', '-', '--coverage', 'lcov.info'];
    const res = await invokeGuardian([...args, '--format', 'json'], {
      input: diff,
      cwd: tmp,
    });
    expect(JSON.parse(res.stdout).findings).toHaveLength(count);
  });
});

describe('the body of an arrow function is scored by the line it starts on', () => {
  it.each<[string, string[], number[], number[]]>([
    [
      'an argument after it goes back to the call',
      ['f(', '  g((i) => [', '    i,', '  ],', '  k,', '  ),', '  k);'],
      [1, 2],
      [1, 2, 2, 2, 1, 1, 1],
    ],
    [
      'the body starts below the arrow',
      ['f(', '  (i) =>', '    i', '      .g(),', '  k);'],
      [1, 3],
      [1, 1, 3, 3, 1],
    ],
    [
      'a bracket alone does not start it',
      ['f((i) => (', '  {', '    i,', '  }', '), k);'],
      [1, 2],
      [1, 2, 2, 2, 1],
    ],
    [
      'a recorded line that starts with a bracket does',
      ['f((i) =>', '  (', '    i as {}', '  ).b(', '    1),', '  k);'],
      [1, 2],
      [1, 2, 2, 2, 2, 1],
    ],
    [
      'an unrecorded one does not',
      ['f((i) =>', '  (', '    i.b(', '      1)', '  ), k);'],
      [1, 3],
      [1, 1, 3, 3, 1],
    ],
    [
      'a string starts it',
      ['f((i) =>', "  'a' +", '  i,', '  k);'],
      [1, 2],
      [1, 2, 2, 1],
    ],
    [
      'a body in a body',
      [
        'f(',
        '  (a) => g(',
        '    (b) => h(',
        '      b,',
        '    ),',
        '  a),',
        'k);',
      ],
      [1, 2, 3],
      [1, 2, 3, 3, 3, 2, 1],
    ],
    [
      'one without a record takes the outer one',
      ['f(', '  (a) => g(', '    (b) => h(', '      b,', '    )),', 'k);'],
      [1, 2],
      [1, 2, 2, 2, 2, 1],
    ],
    [
      'arrows in a row end together',
      ['f(', '  (a) => (b) => [', '    b,', '  ],', '  k);'],
      [1, 2],
      [1, 2, 2, 2, 1],
    ],
    [
      'a line that ends it with more code on it goes back to the call',
      ['f(', '  (i) => [', '    i,', '  ], g(k), [', '  k]);'],
      [1, 2],
      [1, 2, 2, 1, 1],
    ],
    [
      'the other arm of a conditional is not in it',
      ['f(', '  k ? (i) => [', '    i,', '  ] : g(', '    k,', '  ));'],
      [1, 2],
      [1, 2, 2, 1, 1, 1],
    ],
    [
      'a conditional of its own is',
      [
        'f(',
        '  (i) => i ?? j?.k ? g(',
        '    i,',
        '  ) : h(',
        '    j),',
        '  k);',
      ],
      [1, 2],
      [1, 2, 2, 2, 2, 1],
    ],
    [
      'a block in it scores itself, and its end is in the body',
      ['f(', '  (i) => g(() => {', '    h();', '  }),', '  k);'],
      [1, 2, 3],
      [1, 2, 3, 2, 1],
    ],
    [
      'a block body has records of its own',
      ['f(', '  (i) => {', '    h();', '  },', '  k);'],
      [1, 3],
      [1, 1, 3, 1, 1],
    ],
    [
      'it ends with the statement',
      ['a(); const g = (i) => h(', '  i)', 'k(', '  1);'],
      [1, 3],
      [1, 1, 3, 3],
    ],
    [
      'a last argument ends at the bracket of the call',
      ['f(', '  (i) => [', '    i,', '  ]', ');'],
      [1, 2],
      [1, 2, 2, 2, 1],
    ],
    [
      'an object in it, with colons of its own',
      ['f(', '  (i) => ({', '    a: i,', '    b: i,', '  }),', '  k);'],
      [1, 2],
      [1, 2, 2, 2, 2, 1],
    ],
    [
      'the colon of an object does not end its conditional',
      ['f(', '  (i) => i', '    ? { a: i }', '    : h(', '    i),', '  k);'],
      [1, 2],
      [1, 2, 2, 2, 2, 1],
    ],
    [
      'a conditional in an arm of another',
      ['f(', '  k ? (i) => i ? 1 : [', '    i,', '  ] : g(', '    k));'],
      [1, 2],
      [1, 2, 2, 1, 1],
    ],
    [
      'a conditional in brackets in an arm',
      ['f(', '  k ? (i) => g(i ? 1 : 2,', '    i,', '  ) : g(', '    k));'],
      [1, 2],
      [1, 2, 2, 1, 1],
    ],
    [
      'a `??` and a `?.` are no conditionals',
      ['f(', '  k ? (i) => i ?? j?.l([', '    i,', '  ]) : g(', '    k));'],
      [1, 2],
      [1, 2, 2, 1, 1],
    ],
    [
      'a template starts it',
      ['f((i) =>', '  `a', '  ${i}`,', '  k);'],
      [1, 2],
      [1, 2, 2, 1],
    ],
    [
      'a string can be its last line',
      ['f(', '  (i) => i +', "    'x',", '  k);'],
      [1, 2],
      [1, 2, 2, 1],
    ],
    [
      'a string after it goes back to the call',
      ['f(', '  (i) => [', '    i,', "  ], 'x'", ');'],
      [1, 2],
      [1, 2, 2, 1, 1],
    ],
    [
      'the end of a block body goes back to the call',
      ['f(', '  (i) => {', '    h();', '  },', '  k);'],
      [1, 2, 3],
      [1, 2, 3, 1, 1],
    ],
    [
      'a block in it with no record stays without one',
      [
        'f(',
        '  (a) => g(() => {',
        '    h((b) =>',
        '      b',
        '        .c());',
        '  }),',
        '  k);',
      ],
      [1, 2],
      [1, 2, 0, 0, 0, 2, 1],
    ],
    [
      'a line that ends a body and the block around it',
      ['f(', '  (a) => g(() => { const z = (b) => b', '    .c() }),', '  k);'],
      [1, 2],
      [1, 2, 2, 1],
    ],
    [
      'a guess gives way to it',
      ['a(', '  1); f(', '  k,', '  (i) => [', '    i]);'],
      [1, 4],
      [1, 1, 4, 4, 4],
    ],
    [
      'a template around it',
      ['f(`${g((i) => [', '  i,', '])}`,', '  k);'],
      [1],
      [1, 1, 1, 1],
    ],
    [
      'a comparison is no arrow',
      ['f(', '  a >= g(', '    b,', '  ),', '  k);'],
      [1, 2],
      [1, 2, 1, 1, 1],
    ],
  ])('%s', (_, source, measured, expected) => {
    expect(owners(source, measured)).toEqual(expected);
  });

  it('after a statement opened late, an argument goes back to that one', () => {
    const source = [
      'const { a } = f(',
      '  g((i) => [',
      '    i,',
      '  ]),',
      '  k,',
      ');',
    ];
    expect(owners(source, [1, 2])).toEqual([1, 2, 2, 2, 1, 1]);
  });

  it('a `::` does not end it', () => {
    const php = ['f(', "  ['a' => C::d(", '    e,', '  ), k]);'];
    expect(owners(php, [1, 2], 'a.php')).toEqual([1, 2, 2, 1]);
  });

  it('a match arm of Rust is read the same way', () => {
    const rust = [
      'match a {',
      '  B => C::d(',
      '    e,',
      '  ),',
      '  _ => f,',
      '}',
    ];
    expect(owners(rust, [1, 2, 5], 'a.rs')).toEqual([1, 2, 2, 2, 5, 1]);
  });
});

it(
  'stays linear in the depth of nested arrows',
  () => {
    expectScaling((n) => {
      const text = 'f(\n(a) => '.repeat(n * 500) + '1' + ')\n'.repeat(n * 500);
      return () => attributeLines([1], new Set([1, 2]), text, 'a.ts');
    });
  },
  SCALING_TIMEOUT_MS,
);
