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
 * A backtick that opens nothing (JSX text, a regex) swaps template text and
 * code from there on. The glob in a later template then opened a block comment,
 * and the changed lines below it were hidden.
 */
describe('attributeLines: a misread backtick hides nothing (#1565)', () => {
  const statement = 'const r = ok\n  ? one()\n  : two();';
  const heads: [string, string][] = [
    ['a backtick in JSX text', 'const a = <p>Press ` to open</p>;'],
    ['an escaped one in a regex after `)`', 'if (open) /\\`/.test(line);'],
    ['a bare one in a regex after `)`', 'if (open) /`/.test(line);'],
    ['a regex after `of`', 'for (const k of /\\`/) z(k);'],
    ['a comment after a misread division', 'const m = i++ / 2; /* ` */'],
    ['a line comment after one', 'const m = i++ / 2; // the ` key'],
    ['a division after a string', "x = 'a'; y = x\n/ b + '`' / c;"],
  ];

  it.each(heads)('%s, then a glob in a template', (_name, head) => {
    const source = `${head}\nconst g = \`packages/*/src\`;\n${statement}`;
    const at = source.split('\n').length;
    const got = attributeLines(
      [at - 1, at],
      new Set([1, at - 2]),
      source,
      'a.ts',
    );
    expect([...got!.values()]).toEqual([at - 2, at - 2]);
  });

  it.each(heads)('%s, with a real comment further down', (_name, head) => {
    const source = `${head}\nconst g = \`packages/*/src\`;\n${statement}`;
    const at = source.split('\n').length;
    const got = attributeLines(
      [at - 1, at],
      new Set([1, at - 2]),
      `${source}\n/* later */\nz();`,
      'a.ts',
    );
    expect([...got!.values()]).toEqual([at - 2, at - 2]);
  });

  it('a line whose statement is recorded below keeps that owner', () => {
    const source =
      'const a = <p>Press ` to open</p>;\nconst g = `packages/*/src`;\n' +
      'const r =\n  compute();';
    expect(attributeLines([3], new Set([1, 4]), source, 'a.ts')?.get(3)).toBe(
      4,
    );
  });
});

describe('attributeLines: a comment inside a statement never splits it (#1565)', () => {
  it.each([
    [
      'a chain',
      'const r = items\n  /* keep the\n     big ones */\n  .filter(big);',
    ],
    [
      'an initializer',
      'const r =\n  /* pick the\n     label */\n  ok ? one() : two();',
    ],
  ])(
    '%s, after an apostrophe and backticks in JSX text',
    (_name, statement) => {
      const source = `const a = <p>don't use \`x\`</p>;\n${statement}`;
      const got = attributeLines([3, 4, 5], new Set([1, 2]), source, 'a.ts');
      expect([...got!]).toEqual([[5, 2]]);
    },
  );
});

describe('a quoted `*/` before a `/*` in a template (#1553)', () => {
  it('does not hide the changed line after the template', () => {
    const source =
      'const t = `\n"*/" /* x\n`;\nrun(\n  a);\n// */\nconst g = 1;';
    expect(stripComments(source)).toBe(source.replace('// */', ''));
    expect(
      attributeLines([5], new Set([1, 4, 7]), source, 'a.ts')?.get(5),
    ).toBe(4);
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
