import { describe, expect, it } from 'vitest';

import {
  blankMultilineInteriors,
  blankStringContent,
} from '../src/core/string-literals.js';
import { expectScaling, SCALING_TIMEOUT_MS } from './scaling-ratio-testkit.js';

/** The invariant every caller depends on: offsets and line numbers survive. */
function expectShapePreserved(code: string, out: string): void {
  expect(out).toHaveLength(code.length);
  expect(out.split('\n')).toHaveLength(code.split('\n').length);
}

/** Spell an expected result without hand-counting spaces. */
function blanked(text: string): string {
  return ' '.repeat(text.length);
}

describe('blankStringContent', () => {
  it('preserves length and line count so offsets stay valid', () => {
    const code = "const a = 'xyz';\nconst b = `q`;\n";
    expectShapePreserved(code, blankStringContent(code));
  });

  it('blanks single-quoted, double-quoted and template content alike', () => {
    expect(blankStringContent("a('one')")).toBe("a('   ')");
    expect(blankStringContent('a("one")')).toBe('a("   ")');
    expect(blankStringContent('a(`one`)')).toBe('a(`   `)');
  });

  it('leaves the quote characters themselves in place', () => {
    // Rules that key off the DELIMITER (a brittle selector written as '.btn')
    // can still see that a string was there; only its contents go away.
    expect(blankStringContent("x = '.btn'")).toBe("x = '    '");
  });

  it('blanks a template literal that opens and closes on one line', () => {
    // The exact #590 seam: blankMultilineInteriors blanks only the
    // lines strictly inside a literal, so it leaves this one alone.
    const body = "test('a', () => {});";
    expect(blankStringContent(`const f = \`${body}\`;`)).toBe(
      `const f = \`${blanked(body)}\`;`,
    );
  });

  it('blanks across the interior of a genuinely multi-line template', () => {
    const inner = "it('x', () => {});";
    const code = ['const d = `', inner, '`;'].join('\n');
    const out = blankStringContent(code);
    expectShapePreserved(code, out);
    expect(out.split('\n')[1]).toBe(blanked(inner));
  });

  it('treats ${...} interpolation as code, not string content', () => {
    // The interpolated expression is real code and must stay readable, or a
    // rule inside a template-built assertion goes dark.
    const code = 'const s = `a${expect(1)}b`;';
    const out = blankStringContent(code);
    expect(out).toContain('expect(1)');
    expectShapePreserved(code, out);
  });

  it('handles a nested string inside an interpolation', () => {
    const code = "const s = `a${fn('b')}c`;";
    const out = blankStringContent(code);
    expectShapePreserved(code, out);
    expect(out).toContain("fn(' ')");
  });

  it('respects backslash escapes, so an escaped quote does not close', () => {
    const code = "const s = 'a\\'b'; const t = 'c';";
    expect(blankStringContent(code)).toBe("const s = '    '; const t = ' ';");
  });

  it('keeps a quote of the other kind as content', () => {
    const inner = "it('a')";
    expect(blankStringContent(`x = "${inner}"`)).toBe(
      `x = "${blanked(inner)}"`,
    );
  });

  it('does NOT blank to end of file on an unterminated quote', () => {
    // Blanking an unclosed run to EOF would silently disable every downstream
    // rule from that point on -- the abstention shape, inside the linter. An
    // unclosed frame is discarded instead, matching blankMultilineInteriors.
    // A bare backtick in CODE (not a comment) is the case that reaches the
    // discard path; the declaration below it must stay fully readable.
    const code = ['const x = 1; `', "it('y', () => { expect(1); });"].join(
      '\n',
    );
    const out = blankStringContent(code);
    expectShapePreserved(code, out);
    expect(out).toContain('it(');
    expect(out).toContain('expect(1)');
  });

  it('ends an unterminated quote at the newline it cannot cross (#1313)', () => {
    expect(blankStringContent("const a = 'oops;\nconst b = 'x';")).toBe(
      "const a = 'oops;\nconst b = ' ';",
    );
  });

  it('lets an escaped newline continue a quoted string', () => {
    expect(blankStringContent("a = 'x\\\ny'; b = 'z';")).toBe(
      "a = '  \n '; b = ' ';",
    );
  });

  it('reads a CRLF line continuation as one escape', () => {
    expect(blankStringContent("a = 'x\\\r\ny'; b = 'z';")).toBe(
      "a = '   \n '; b = ' ';",
    );
  });

  it('does not let a stray backtick in a comment open a literal at all', () => {
    // Comment-skipping means this never even reaches the discard path. The
    // real `'y'` argument still blanks -- suppression must stay scoped to
    // string CONTENT, not spread to the code around it.
    const code = ['// a stray ` in a comment', "it('y', () => {});"].join('\n');
    const out = blankStringContent(code);
    expect(out.split('\n')[0]).toBe('// a stray ` in a comment');
    expect(out.split('\n')[1]).toBe("it(' ', () => {});");
  });

  it('ignores quotes inside a line comment', () => {
    // An apostrophe in prose ("don't") would otherwise open a phantom string
    // and blank real code until the next quote.
    const code = ["// don't do this", "it('x', () => { expect(1); });"].join(
      '\n',
    );
    const out = blankStringContent(code);
    expect(out.split('\n')[0]).toBe("// don't do this");
    expect(out).toContain('expect(1)');
  });

  it('ignores quotes inside a block comment', () => {
    const code = "/* don't */ it('x', () => {});";
    expect(blankStringContent(code)).toBe("/* don't */ it(' ', () => {});");
  });

  // #1192: the skills' per-line helper had this flaw; the engine never did.
  // Pinned so the two readings cannot drift apart.
  it('ignores quotes inside a regex literal', () => {
    const code = "expect(x).toMatch(/it's/); label('Date.now()');";
    expect(blankStringContent(code)).toBe(
      "expect(x).toMatch(/it's/); label('          ');",
    );
  });

  it('reads `a / b / c` as division, not as a regex literal', () => {
    const code = "const h = a / b / c, s = '/'; stamp(Date.now());";
    expect(blankStringContent(code)).toBe(
      "const h = a / b / c, s = ' '; stamp(Date.now());",
    );
  });

  it('blanks python triple-quoted blocks when python is set', () => {
    const code = ['DIFF = """', 'def test_x():', '"""', 'assert 1'].join('\n');
    const out = blankStringContent(code, { python: true });
    expectShapePreserved(code, out);
    expect(out).not.toContain('def test_x');
    expect(out).toContain('assert 1');
  });

  it('treats # as a comment only in python mode', () => {
    // `#` opens a private field in JS, so it must not eat the rest of the line
    // there; in Python it is a comment and its apostrophes are prose.
    expect(blankStringContent("obj.#x = 'a';")).toBe("obj.#x = ' ';");
    const out = blankStringContent("# don't\nx = 'a'", { python: true });
    expect(out.split('\n')[0]).toBe("# don't");
    expect(out.split('\n')[1]).toBe("x = ' '");
  });

  // #1704: an f-string's `{...}` replacement field is code, like a template's
  // `${...}`; `{{`/`}}` are escapes and stay content.
  it.each([
    ['f"a{g(x)}b"', 'f" {g(x)} "'],
    ["rf'{g(x)}'", "rf'{g(x)}'"],
    ['Fr"{d["k"]}"', 'Fr"{d[" "]}"'],
    ['f"{{g(x)}}"', 'f"        "'],
    ['f"{x:>{w}}!"', 'f"{x: {w}  "'],
    ['f"{d[1:2]}"', 'f"{d[1:2]}"'],
    ['f"{x!r:^9}"', 'f"{x!r:   "'],
    ['b"{g(x)}"', 'b"      "'],
    ['elif"{g(x)}"', 'elif"      "'],
    ['g(f, "{x}")', 'g(f, "   ")'],
  ])('keeps python f-string fields as code: %s', (code, expected) => {
    expect(blankStringContent(code, { python: true })).toBe(expected);
  });

  // A format spec is content, not code: its fill may be a quote, and read as
  // code that quote opened a phantom string that swallowed the next line's
  // real literal (#1704 review).
  it('reads a quote fill in a format spec as content, not a delimiter', () => {
    const code = `x = f"{v:'>10}"\ny = 'secret'`;
    expect(blankStringContent(code, { python: true })).toBe(
      `x = f"{v:     "\ny = '      '`,
    );
  });

  it('keeps fields of a triple-quoted f-string across lines', () => {
    const code = 'f"""\nx {g(x)}\n"""';
    expect(blankStringContent(code, { python: true })).toBe(
      'f"""\n  {g(x)}\n"""',
    );
  });

  it('is a no-op on source containing no strings', () => {
    const code = 'const a = 1 + 2;\nconst b = a * 3;\n';
    expect(blankStringContent(code)).toBe(code);
  });

  // #861: spans are UTF-16 offsets, so the blanking must index UTF-16 units
  // too. Splitting by code point collapsed each surrogate pair to one space
  // and shifted every offset after the first emoji.
  it('preserves length when a literal holds an astral character', () => {
    const code = "const g = ['🟢', '👍'];\nit('after', () => {});\n";
    const out = blankStringContent(code);
    expectShapePreserved(code, out);
    expect(out.slice(out.indexOf('it('))).toBe("it('     ', () => {});\n");
  });

  it('blanks the right units after an astral character in a comment', () => {
    const code = "// every 👎 counts\nconst s = 'abc';\n";
    expect(blankStringContent(code)).toBe(
      "// every 👎 counts\nconst s = '   ';\n",
    );
  });
});

describe('blankMultilineInteriors', () => {
  it('blanks inner lines once, with nested and neighbouring literals', () => {
    const code = 'a(`x\n${b(`y\nin1\nz`)}\nin2\n`);\nkeep();\nc(`p\nin3\nq`);';
    expect(
      blankMultilineInteriors(code)
        .split('\n')
        .map((l) => l.trim()),
    ).toEqual(['a(`x', '', '', '', '', '`);', 'keep();', 'c(`p', '', 'q`);']);
  });

  it('still blanks a closed literal nested in one that never closes', () => {
    const code = 'a(`x ${b(`y\nin1\nz`)}\nkeep();';
    expect(blankMultilineInteriors(code)).toBe(code.replace('in1', '   '));
  });

  it(
    'reads deeply nested templates in linear time',
    () => {
      expectScaling((m) => {
        const code = '`\n${'.repeat(1000 * m) + '}\n`'.repeat(1000 * m);
        return () => blankMultilineInteriors(code);
      });
    },
    SCALING_TIMEOUT_MS,
  );
});

describe('literal boundaries, pinned to the exact output', () => {
  it.each([
    [
      'an unterminated double quote',
      "a = \"oops;\nb = 'x';",
      "a = \"oops;\nb = ' ';",
    ],
    ['a quote straight after a comment', "/* c */'ab'", "/* c */'  '"],
    [
      'text around an interpolation',
      '`ab${ {k: {}} }cd`',
      '`  ${ {k: {}} }  `',
    ],
  ])('%s', (_name, code, expected) => {
    expect(blankStringContent(code)).toBe(expected);
  });

  it('nested brackets inside an f-string field stay code', () => {
    expect(blankStringContent('f"{g({1: 2})}ab"', { python: true })).toBe(
      'f"{g({1: 2})}  "',
    );
  });
});
