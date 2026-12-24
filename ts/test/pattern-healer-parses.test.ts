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

import { reportAbstention } from './abstention-testkit.js';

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
if (!hasPython) {
  reportAbstention(
    'healed python',
    'python3 not found — no healed Python file was parsed on this run.',
  );
}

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

// The lexer can take code for text. A wait it hides must not read as a clean
// file: it is healed where that is sure, and named everywhere else.
describe('a wait the lexer cannot see is never silent (#2121)', () => {
  const wait = '  await page.waitForTimeout(5);';

  it.each([
    ['a regex after a block', 'x.ts', '  if (f) {} /\\/*$/.test(f);\n'],
    [
      'a backtick in a regex',
      'x.ts',
      '  if (a) {} /`/.test(b);\n',
      '\n  f(`x`);',
    ],
    [
      'a // in a string',
      'x.ts',
      "  if (a) {} /`/.x;\n  u = 'http://y';",
      '\n  f(`x`);',
    ],
    ['an open block comment', 'x.ts', '  /* never closed\n'],
    ['a block comment', 'x.ts', '  /*\n', '\n  */'],
    ['// inside a template', 'x.ts', '  if (a) {} /`/.x;\n  t = `\n// `;'],
    [
      'a // comment that ends one above',
      'x.ts',
      '  if (a) {} /`/.x;\n/*\n// */',
      '\n  f(`x`);',
    ],
  ])('names a wait below %s', (_name, file, above, below = '') => {
    const source = inTest(above + wait + below);
    const line = source.split('\n').findIndex((l) => l.includes('page.w')) + 1;
    const result = heal(file, source);
    expect(result.patched_content).toBe(source);
    expect(result.skipped).toEqual([
      expect.stringMatching(
        `${file}:${line}: .*looks like it is inside a comment or string; check it`,
      ),
    ]);
    expect(result.unhealed).toBe(1);
  });

  it.each([
    ['a /* in JSX text', '  render(<p>src/*</p>);\n', ''],
    [
      'backticks in JSX text',
      '  render(<p>a ` b</p>);\n',
      '\n  render(<p>`</p>);',
    ],
  ])('heals a .js wait below %s', (_name, above, below) => {
    const result = heal('jsx.spec.js', inTest(above + wait + below));
    expect(result.changes.map((c) => c.line)).toEqual([3]);
    expect(result.skipped).toEqual([]);
  });

  it('names a wait far along a line without reading back each time', () => {
    const source = '// ' + 'page.waitForTimeout(5);'.repeat(20000);
    expect(heal('min.ts', source).unhealed).toBeGreaterThan(19000);
  }, 2000);

  it('keeps line order when seen and hidden waits mix', () => {
    const source = `/*\npage.waitForTimeout(1)\n*/\nf(page.waitForTimeout(2));\n`;
    expect(
      heal('mix.spec.ts', source).skipped.map((n) => /ts:(\d+)/.exec(n)?.[1]),
    ).toEqual(['2', '4']);
  });

  it.each([
    ['x.ts', '// page.waitForTimeout(5);\n'],
    ['x.ts', '  f(); // was page.waitForTimeout(5)\n'],
    ['x.ts', '/**\n * page.waitForTimeout(5);\n */\n'],
    ['x.ts', "it('page.waitForTimeout(5) is slow', f);\n"],
    ['x.py', "# don't time.sleep(5)\n"],
  ])('says nothing about certain text in %s: %s', (file, source) => {
    expect(heal(file, source).skipped).toEqual([]);
  });

  it.each([
    ['a quote before #', "x = '#'; f(time.sleep(5))\n"],
    ['a triple quote after #', '# """; time.sleep(5)\n'],
  ])('is not certain in Python with %s', (_name, source) => {
    expect(heal('x.py', source).skipped).toHaveLength(1);
  });
});

it.each([
  ['a.ts', 'if (a) {} /`/.x;\npage.waitForTimeout( // x)\n5);\n'],
  ['a.ts', 'if (a) {} /`/.x;\npage.waitForTimeout( /* x)\n*/ 5);\n'],
  ['a.ts', 'if (a) {} /`/.x;\nif /* c */ (x)\npage.waitForTimeout(5);\ng();\n'],
  ['a.py', 'x = """\n# (\ntime.sleep(5)\n'],
])('heals nothing below text the lexer gave up on: %s', (f, s) => {
  const result = heal(f, s);
  expect(result.patched_content).toBe(s);
  expect(result.unhealed).toBe(1);
});

describe('a wait the code around it needs is named (#2121)', () => {
  const W = 'page.waitForTimeout(5)';
  const long = `/* ${'why '.repeat(50)}*/`;

  it.each([
    ['if, far from its (', 'a.ts', `if ${long} (x)\n${W};\ng();\n`],
    ['for await', 'a.ts', `for   await ${long} (const a of b)\n${W};\ng();\n`],
    ['export default', 'a.ts', `export default\n${W};\ng();\n`],
    ['a for update', 'a.ts', `for (let i = 0; i < 3;\n${W}\n) g();\n`],
    ['a for test', 'a.ts', `for (let i = 0;\n${W};\ni++) g();\n`],
    ['a ?: in a case', 'a.ts', `switch (a) {\ncase 1: x = c ? b :\n${W};\n}\n`],
    ['a label in a case', 'a.ts', `switch (a) {\ncase 1: b:\n${W};\ng();\n}\n`],
    ['a default: key', 'a.ts', `const o = {\n default:\n${W}\n};\n`],
    ['a JSX attribute', 'a.tsx', `const a = <A b={\n${W}\n} />;\n`],
    ['a second JSX child', 'a.jsx', `const a = <A>{x}{\n${W}\n}</A>;\n`],
    ['a JSX child', 'a.jsx', `const a = <A>{\n${W}\n}</A>;\n`],
    ['a Svelte attribute', 'a.svelte', `<A b={\n${W}\n} />\n`],
    [
      'a ) whose ( the lexer hid',
      'a.ts',
      `if (a) {} /\`/.x;\nif (y /*\`*/)\n${W};\ng();\n`,
    ],
    ['if in .vue', 'a.vue', `<script>\nif (x)\n${W};\ng();\n</script>\n`],
    ['if in .svelte', 'a.svelte', `<script>\nif (x)\n${W};\ng();\n</script>\n`],
    ['a lambda', 'a.py', 'x = (lambda:\ntime.sleep(5)\nif c else d)\n'],
    ['a generator', 'a.py', 'x = [lambda:\ntime.sleep(5)\nfor a in b]\n'],
  ])('%s', (_name, file, source) => {
    const result = heal(file, source);
    expect(result.changes).toEqual([]);
    expect(result.skipped).toEqual([
      expect.stringContaining('the code around it needs it'),
    ]);
  });

  it.each([
    ['a script', 'a.vue', `<script>\nf();\n${W};\n</script>\n`],
    [
      'a typed function',
      'a.tsx',
      `f(async (): Promise<void> => {\n${W}\n});\n`,
    ],
    ['a .ts function', 'a.ts', `function f(): A<B> {\n${W}\n}\n`],
    ['a .tsx function', 'a.tsx', `function f(): A<B> {\n${W};\n}\n`],
    ['a longer one', 'a.tsx', `function f(): A<B> {\n${W}\ng()\n}\n`],
    ['code below an f-string', 'a.py', 'x = (f"{a:>3}")\ntime.sleep(5)\n'],
    ['a try block', 'a.tsx', `try {\n${W}\n} finally {\n${W}\n}\n`],
    ['a call before a bracket', 'a.ts', `f([1], { a: (2) });\n${W};\n`],
    ['default: of a switch', 'a.ts', `switch (a) {\ndefault:\n${W};\n}\n`],
  ])('still heals in %s', (_name, file, source) => {
    expect(heal(file, source).skipped).toEqual([]);
  });

  it.each(['a.PY', 'a.pyw'])('%s is Python', (file) => {
    const source = 'if x:\n    time.sleep(5)\npage.click("a")\n';
    expect(heal(file, source).patched_content).toMatch(
      /^if x:\n {4}pass {2}# TODO.*\npage\.click\("a"\)\n$/,
    );
  });
});

describe('every spelling of a page wait is healed or named (#2127)', () => {
  it.each([
    'await this.page.waitForTimeout(5);',
    'await page?.waitForTimeout(5);',
    'page . waitForTimeout(5)',
    'this.page ?. waitForTimeout(5);',
  ])('heals %s', (line) => {
    const result = heal('spelling.ts', `f();\n${line}\ng();\n`);
    expect(result.patched_content).toMatch(/^f\(\);\n\/\/ TODO.*\ng\(\);\n$/);
    expect(result.unhealed).toBe(0);
  });

  it.each([
    ['this.page.waitForTimeout', 'if (a)\nawait this.page.waitForTimeout(5);'],
    ['page?.waitForTimeout', 'if (a)\nawait page?.waitForTimeout(5);'],
    ['page!.waitForTimeout', '\nawait page!.waitForTimeout(5);'],
    ['page.waitForTimeout', '\nawait page\n  .waitForTimeout(5);'],
    ['page.waitForTimeout', '\nawait app.page.waitForTimeout(5);'],
  ])('names %s in %j', (name, body) => {
    const source = `${body}\ng();\n`;
    const result = heal('spelling.ts', source);
    expect(result.patched_content).toBe(source);
    expect(result.skipped).toEqual([
      expect.stringContaining(`spelling.ts:2: ${name.replace('this.', '')}(`),
    ]);
  });

  it.each(['homepage.waitForTimeout(5);', 'a.time.sleep(5);'])(
    'leaves %s alone',
    (line) => {
      expect(heal('other.ts', `${line}\n`).skipped).toEqual([]);
    },
  );

  it.each(['\r', '\u2028'])('heals a wait after a // comment and %j', (eol) => {
    const result = heal('eol.ts', `// c${eol}a();\npage.waitForTimeout(5);\n`);
    expect(result.unhealed).toBe(0);
    const same = heal('eol.ts', `// c${eol}page.waitForTimeout(5);\n`);
    expect(same.unhealed).toBe(1);
  });

  it.each([
    'if (a) /`/.test(b);\nif (d) // use ` here\n',
    'if (a) /`/.test(b);\nif (d) a(); else // use ` here\n',
    'if (a) /\\(/.test(b); if (total / 2)\n',
  ])('sees the if a regex after a ) used to hide: %j', (above) => {
    const source = `${above}  page.waitForTimeout(5);\ng();\n`;
    const result = heal('regex.ts', source);
    expect(result.patched_content).toBe(source);
    expect(result.unhealed).toBe(1);
  });
});
