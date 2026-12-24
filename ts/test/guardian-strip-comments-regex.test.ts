/**
 * #1515: `stripComments` read `//` and `/*` inside a regex literal as comment
 * openers. Both callers of that one function are pinned here, because the same
 * bug has a different cost in each.
 *
 * - The continuation lexer lost the rest of the line, saw an open paren and
 *   fell back to "nearest record above" for the whole file: noisy, fail closed.
 * - The type-only detector lost real code, so a module could be proven
 *   type-only with a runtime statement in it: a suppressed finding, fail open.
 *
 * Telling a regex from division is a guess, so each wrong guess is pinned too.
 * A division read as a regex usually keeps comment text as code (noise), and may
 * not cross a quote, because that exposes a `/*` in a string. A regex read as
 * division drops no text it could hold (#1553), and the detector below refuses
 * the `/` it leaves behind. After a guess, a `/*` must close on its line (#1583).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { attributeLines } from '../src/guardian/diff-coverage/lexical/continuation.js';
import { stripComments } from '../src/guardian/diff-coverage/lexical/comments.js';
import { isTypeOnlyModule } from '../src/guardian/diff-coverage/type-only.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

/** The line from `report-anchor.ts` that #1515 was found on. */
const TRIGGER = "const clean = p.replace(/^\\.\\//, '');";

describe('stripComments: a regex literal is code', () => {
  it.each([
    ['ending in an escaped slash (#1515)', TRIGGER],
    ['with `/` in a character class', "s.replace(/[/]/g, '-');"],
    ['with `//` in a character class', 'const r = /[//]/;'],
    ['with `/*` in a character class', 'const r = /[/*]/;'],
    ['with `/*` after an escaped slash', 'const r = /a\\/*b/;'],
    ['with a quote in it', "const q = /'/; const s = '//';"],
    ['after a return', 'return /\\/\\//.test(s);'],
    ['at the very start of a file', '/\\/\\//.test(s);'],
  ])('%s', (_name, line) => {
    expect(stripComments(line)).toBe(line);
  });

  it('after a block comment', () => {
    expect(stripComments('const r = /* a */ /\\/\\//;')).toBe(
      'const r =  /\\/\\//;',
    );
  });

  it('keeps the regex-or-division context across a line break', () => {
    const source = 'const r =\n  /^\\.\\//;\nconst t = 1;';
    expect(stripComments(source)).toBe(source);
  });

  it('keeps the context across a block comment that spans lines', () => {
    const source = 'const r = /* one\n  two */ /^\\.\\//;';
    expect(stripComments(source)).toBe('const r = \n /^\\.\\//;');
  });

  it('a `/*` inside a regex does not blank the following lines', () => {
    const source = 'const r = /a\\/*b/;\nregister();\nconst s = 1; // */';
    expect(stripComments(source)).toBe(
      'const r = /a\\/*b/;\nregister();\nconst s = 1; ',
    );
  });
});

describe('stripComments: a real comment is still a comment', () => {
  it.each([
    ['after a regex', 'const r = /x\\//; // note', 'const r = /x\\//; '],
    ['directly after a regex', 'const r = /x\\///// note', 'const r = /x\\//'],
    ['block, after a regex', 'f(/x\\//, /* a */ 1);', 'f(/x\\//,  1);'],
    ['after a division', 'const c = a / b // note', 'const c = a / b '],
    ['after two divisions', 'a / b / c // note', 'a / b / c '],
    ['after a called division', 'f(a) / g(b) // note', 'f(a) / g(b) '],
    ['after an indexed division', 'a[0] / 2 // note', 'a[0] / 2 '],
    ['after a member division', 'a.length / 2 // note', 'a.length / 2 '],
    ['where a regex could start', 'const r = // note', 'const r = '],
    ['block, where a regex could start', 'f(/* a */ 1)', 'f( 1)'],
    ['after a string', "type A = 'x' // note", "type A = 'x' "],
    ['after a string, block', "f('x' /* a */)", "f('x' )"],
  ])('%s', (_name, line, expected) => {
    expect(stripComments(line)).toBe(expected);
  });

  it('a `/*` after a division still opens a block comment', () => {
    expect(stripComments('a / b /* one\ntwo */ + c')).toBe('a / b \n + c');
  });

  it('does not let a comment supply the regex-or-division context', () => {
    // The `=` is in the comment, so the `/` after `a` is still a division.
    expect(stripComments('a /* = */ / b // note')).toBe('a  / b ');
  });
});

describe('stripComments: slashes in strings and templates', () => {
  it.each([
    [
      'single quotes',
      "const u = 'http://x'; // note",
      "const u = 'http://x'; ",
    ],
    ['double quotes', 'const g = "**/*.ts"; // note', 'const g = "**/*.ts"; '],
    ['a template', 'const u = `http://x`; // note', 'const u = `http://x`; '],
    [
      'a template hole',
      'const p = `${a}/${b}`; // note',
      'const p = `${a}/${b}`; ',
    ],
    [
      'an escaped quote',
      "const s = 'a\\'//b'; // note",
      "const s = 'a\\'//b'; ",
    ],
    ['a string before a regex', "f('/', /\\//); // note", "f('/', /\\//); "],
  ])('%s', (_name, line, expected) => {
    expect(stripComments(line)).toBe(expected);
  });
});

describe('stripComments: a wrong guess keeps code rather than dropping it', () => {
  it.each([
    // The rule has no `++` case, so this division reads as a regex.
    ['a division after `++`', 'i++ / 2 // note'],
    // A string does not update the context, so `=` still precedes this `/`.
    ['a division after a string', "const x = 'a' / b // note"],
    // TSX, with the same stale context.
    ['a closing tag', '</div> // note'],
  ])('%s: the comment text stays, as code', (_name, line) => {
    expect(stripComments(line)).toBe(line);
  });

  it('a block comment after a misread division stays code, not hidden', () => {
    const source = 'i++ / 2 /* one\nregister();\n*/';
    expect(stripComments(source)).toBe(source);
  });

  it('a `//` in a regex misread as division keeps the rest of its line', () => {
    // No rule entry for `)`: `if (x) /re/` reads as division. Until #1553 the
    // rest of the line went.
    const source = 'if (x) /a\\//.test(y);\nregister();';
    expect(stripComments(source)).toBe(source);
  });
});

describe('stripComments: a `/*` where a regex may be is not a comment (#1553)', () => {
  // Only after `)`, or a keyword the rule lacks. This was pinned as a known
  // limit until #1553: it blanked the lines up to the next `*/`, and the
  // continuation lexer read a changed line there as non-executable.
  it.each([
    ['after `)`', 'if (x) /a\\/*b/.test(y);'],
    ['in a character class', 'if (x) /[/*]/.test(y);'],
    ['after a keyword the rule lacks', 'else /a\\/*b/.test(y);'],
    ['after a real division', 'n = a / b; if (x) /a\\/*b/.test(y);'],
    ['holding a backtick', 'if (x) /`\\/*b/.test(y); f(`/*`);'],
    ['holding a quote before a template', "if (x) /'/.test(y); f(`/*`);"],
  ])('%s: later lines are kept', (_name, head) => {
    const source = `${head}\nrun();\nconst g = \`a/*.ts\`;\nz(); /* */`;
    const lines = stripComments(source).split('\n');
    expect(lines.slice(0, 2)).toEqual([head, 'run();']);
    expect(lines[3]).toBe('z(); ');
  });

  it('the changed line after one is attributed, not hidden', () => {
    const source = 'if (x) /a\\/*b/.test(y);\nrun(\n  a);\n// */\nz();';
    const at = attributeLines([3], new Set([1, 2, 5]), source, 'a.ts');
    expect(at?.get(3)).toBe(2);
  });

  it('a comment between a division and a later slash is still a comment', () => {
    expect(stripComments('a / b /* c */ / d; // e')).toBe('a / b  / d; ');
  });

  // The quoted shape cost 1.1 s at 800 kB while each `/` searched the line for
  // a backtick; a native search is fast, so the size has to be large to show it.
  it.each([
    ['classes that never close', 'a/[b ', 4000],
    ['slashes around quotes', "a/'b'", 20_000],
    ['regexes that never close', '/[', 1000],
  ])(
    'stays linear on %s',
    (_name, unit, n) => {
      expectScaling((m) => {
        const source = unit.repeat(n * m);
        return () => stripComments(source);
      });
    },
    SCALING_TIMEOUT_MS,
  );
});

describe('a guessed regex may not cross a quote (PR #1548 review)', () => {
  /** `head`, then a statement whose second line has no record of its own. */
  const followedByStatement = (head: string): string =>
    [
      'export function f() {',
      head,
      '  run(',
      '    other());',
      '  const n = 1;',
      '  return n; // */',
      '}',
    ].join('\n');
  const MEASURED = new Set([2, 3, 5, 6]);

  /** What the changed, unrecorded line 4 maps to: its statement, or nothing. */
  const line4Owner = (head: string): number | undefined =>
    attributeLines([4], MEASURED, followedByStatement(head), 'a.ts')?.get(4);

  it.each([
    ['a division after a string', "  const a = 'x' / b; const u = '/' + '/*';"],
    ['a division after `++`', "  const r = i++ / 2; const u = s + '/' + '/*';"],
    ['TSX attributes', '  const v = <A b="x" /><C d="/" e="/*" />;'],
    ['double quotes', '  const a = "x" / b; const u = "/" + "/*";'],
    ['a template', "  const a = 'x' / b; const u = `/` + `/*`;"],
    ['a quote in a class', "  const a = 'x' / b['k']; const u = '/' + '/*';"],
    ['no closing slash', "  const a = 'x' / b; const u = '/*';"],
  ])('%s: a `/*` in a string hides nothing', (_name, head) => {
    expect(line4Owner(head)).toBe(3);
  });

  // Which of the two readings is right can't be told from here, so neither may
  // blank a line. On the base branch these did, by reading the regex as division.
  it.each([
    ['a real regex with a quote', "  const q = /'/; const u = '/*';"],
    ['a real regex with both quotes', '  const q = /[\'"]/; const u = "/*";'],
  ])('%s: a `/*` in a string hides nothing', (_name, head) => {
    expect(line4Owner(head)).toBe(3);
  });

  it('keeps the rest of the line as code, comment text included', () => {
    const line = "const q = /'/; // it's /* not opened";
    expect(stripComments(`${line}\nrun();`)).toBe(`${line}\nrun();`);
  });

  it('an escaped quote is not a crossing: the regex still closes', () => {
    expect(stripComments("const q = /\\'/; // it's")).toBe("const q = /\\'/; ");
  });

  it('a quote after the closing slash is not a crossing', () => {
    expect(stripComments("f(/a/, '/*'); // note")).toBe("f(/a/, '/*'); ");
  });

  it('the type-only detector still refuses what the line keeps', () => {
    const root = mkdtempSync(join(tmpdir(), 'canary-type-only-quote-'));
    try {
      mkdirSync(join(root, 'src'));
      writeFileSync(
        join(root, 'src/shape.types.ts'),
        "export type A = 'x' / b; type U = '/' | '/*';\nregister('x');\n// */\n",
        'utf-8',
      );
      expect(isTypeOnlyModule('src/shape.types.ts', root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('after a guessed regex, a `/*` must close on its line (#1583)', () => {
  /** The #1583 repro: `head`, then a statement whose second line has no record. */
  const followedByStatement = (head: string): string =>
    [
      'export function f() {',
      head,
      '  run(',
      '    other());',
      '  const n = 1;',
      '  return n; // */',
      '}',
    ].join('\n');
  const MEASURED = new Set([2, 3, 5, 6]);

  it.each([
    [
      'a glob in the comment, after a string',
      "  const a = 'x' / b; // a/b/*.ts",
    ],
    ['a comment starting `//*`, after `++`', '  const r = i++ / 2; //* old'],
    ['a glob in the comment, after `++`', '  const r = i++ / 2; // a/b/*.ts'],
    [
      'a comment starting `//*`, after a string',
      "  const a = 'x' / b; //* old",
    ],
  ])('%s: no block opens, nothing is hidden', (_name, head) => {
    const source = followedByStatement(head);
    expect(attributeLines([4], MEASURED, source, 'a.ts')?.get(4)).toBe(3);
    const blanked = stripComments(source)
      .split('\n')
      .filter((line) => line.trim() === '');
    expect(blanked).toHaveLength(0);
  });

  it('a one-line block after a regex is still stripped', () => {
    expect(stripComments('const r = /a/; /* note */ f();')).toBe(
      'const r = /a/;  f();',
    );
  });

  it('a multi-line block after a real regex stays code: noise, not hidden', () => {
    // The cost of the rule: the comment's later lines are read as code.
    const source = 'const r = /a/; /* one\ntwo */\nrun();';
    expect(stripComments(source)).toBe(source);
  });

  it('a block opened on a line with no guess still spans lines', () => {
    expect(stripComments('const r = 1; /* one\ntwo */ run();')).toBe(
      'const r = 1; \n run();',
    );
  });
});

describe('continuation lexer: a regex no longer costs the whole file', () => {
  /** Line 3 belongs to line 4's statement; "nearest above" would say line 2. */
  const withLine2 = (line2: string): string =>
    [
      'export function f(p: string): string {',
      line2,
      '  const value =',
      '    compute(p);',
      '  return value;',
      '}',
    ].join('\n');
  const MEASURED = new Set([2, 4, 5]);

  it.each([
    ['the #1515 trigger', `  ${TRIGGER}`],
    ['a comment after a regex', "  const c = p.replace(/\\//g, ''); // note ("],
    ['`/` in a character class', "  const c = p.replace(/[/(]/g, '');"],
    ['`/*` in a regex', '  const c = /a\\/*(/.test(p);'],
    ['a comment after a division', '  const c = p.length / 2; // note ('],
    ['slashes in a string', "  const c = 'http://('; // note ("],
    ['slashes in a template', '  const c = `http://(`; // note ('],
  ])('groups statements after %s', (_name, line2) => {
    const at = attributeLines([3], MEASURED, withLine2(line2), 'a.ts');
    expect(at?.get(3)).toBe(4);
  });

  it('a regex misread as division still falls back, to the noisy answer', () => {
    // After `)` the rule says division, so the regex's own `(` stays open.
    const source = withLine2('  if (p) /\\(\\//.test(p);');
    expect(attributeLines([3], MEASURED, source, 'a.ts')?.get(3)).toBe(2);
  });

  it('a wrong guess that keeps comment text does not lose the file', () => {
    // Both passes read this line the same way, so the kept `(` stays skipped.
    const at = attributeLines(
      [3],
      MEASURED,
      withLine2('  i++ / 2 // note ('),
      'a.ts',
    );
    expect(at?.get(3)).toBe(4);
  });
});

describe('type-only detector: a regex cannot hide a runtime statement', () => {
  let root: string;

  function typeOnly(body: string): boolean {
    const rel = 'src/shape.types.ts';
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, rel), body, 'utf-8');
    return isTypeOnlyModule(rel, root);
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canary-type-only-regex-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('a `//` in a regex does not hide the rest of its line', () => {
    expect(typeOnly("export type A = /\\//; register('x');\n")).toBe(false);
  });

  it('a `/*` in a regex does not hide the following lines', () => {
    const body = "export type A = /a\\/*b/;\nregister('x');\n// */\n";
    expect(typeOnly(body)).toBe(false);
  });

  it('a regex at the top level is runtime', () => {
    expect(typeOnly("/\\//.test('x');\n")).toBe(false);
  });

  // A type has no division or regex, so whatever `/` survives stripping is the
  // proof. These pass the bracket count once the slashes are kept or dropped.
  it.each([
    [
      'a regex read as division, `//`',
      "export type A = B /\\//; register('x');",
    ],
    [
      'a regex read as division, `/*`',
      "export type A = B /a\\/*b/;\nregister('x');\n// */",
    ],
    ['a regex with a quote in it', "export type A = /'/; register('x');"],
    ['a regex balancing a bracket', "export type A = /(//)register('x');"],
    ['a regex hiding a closer', 'export type A = /(/*]'],
    ['a `/` in a multi-line template', 'export type A = `a\n/b`;'],
  ])('any `/` left in the code keeps the finding: %s', (_name, body) => {
    expect(typeOnly(`${body}\n`)).toBe(false);
  });

  it('a comment kept as code by a wrong guess keeps the finding', () => {
    expect(typeOnly("export type A = 'a' / 2; // note\n")).toBe(false);
  });

  it('a block comment a wrong guess did not open exposes what follows', () => {
    const body = "export type A = 'a' / 2; /* one\nregister('x');\n*/\n";
    expect(typeOnly(body)).toBe(false);
  });

  it.each([
    ['a line comment', 'export type A = string; // see /a/b\n'],
    ['a slash in a string type', "export type A = 'a//b' | '/*'; // note\n"],
    ['a JSDoc block', '/**\n * a / b // c\n */\nexport type A = string;\n'],
    ['a comment in a body', "export interface A {\n  p: '/x'; // q / r\n}\n"],
    ['a template type', 'export type A = `/${string}//`; // note\n'],
    ['a block comment before a type', '/* a */ export type A = string;\n'],
  ])('a real type module stays type-only: %s', (_name, body) => {
    expect(typeOnly(body)).toBe(true);
  });
});
