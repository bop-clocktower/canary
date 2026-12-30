// Shapes savant used to report that carry no shared state and no cross-test
// order (#1389, #1390). Each group keeps a control that must still be flagged.

import { describe, expect, it } from 'vitest';

import { scanText } from '../claude-code/savant/scripts/scanner.mjs';

const found = (text: string, name = 'a.test.ts') =>
  scanText(text, name).map((f) => `${f.ruleId.split('-')[0]}:${f.line}`);

// Assembled so this file's own text is not an ordering directive.
const RUNS_BEFORE = ['runs', 'before'].join(' ');
const MUST_RUN = ['must', 'run', 'before'].join(' ');

describe('SV001 inside a template literal (#1389)', () => {
  it('ignores a declaration in the source of a child-process script', () => {
    const src =
      'const CHILD = `\nconst out = {};\nfor (const f of files) out[f] = 1;\n`;\n' +
      "it('x', () => run(CHILD));\n";
    expect(found(src)).toEqual([]);
  });

  it('ignores it when the template interpolates', () => {
    const src =
      'const CHILD = `\n${`nested`}\nconst out = {};\nout.a = ${JSON.stringify({ a: 1 })};\n`;\n';
    expect(found(src)).toEqual([]);
  });

  it('still flags a real module mutable after a template closes', () => {
    const src =
      "const T = `\ntext\n`;\nconst seen = {};\nit('x', () => {\n  seen.a = 1;\n});\n";
    expect(found(src)).toEqual(['SV001:4']);
  });

  it('is not thrown off by a backtick in a comment, string or regex', () => {
    const src =
      "// a ` here\nconst q = '`';\nconst r = /`/;\nconst seen = [];\nit('x', () => {\n  seen.push(1);\n});\n";
    expect(found(src)).toEqual(['SV001:4']);
  });
});

describe('SV004 on a comment narrating one test (#1390)', () => {
  const inBody = (comment: string) =>
    `describe('d', () => {\n  it('replays', async () => {\n    ${comment}\n    await replay(app);\n  });\n});\n`;

  it.each([
    `// The launch replay ${RUNS_BEFORE} the upload settles.`,
    `await go(); // ${RUNS_BEFORE} the upload settles`,
    `/* the replay ${RUNS_BEFORE} the upload */`,
  ])('ignores %s', (comment) => {
    expect(found(inBody(comment))).toEqual([]);
  });

  it.each([
    `// ${MUST_RUN} the next test`,
    `// ${RUNS_BEFORE} the rest of the suite`,
  ])('still flags a comment about other tests: %s', (comment) => {
    expect(found(inBody(comment))).toEqual(['SV004:3']);
  });

  it('still flags a comment outside any test body', () => {
    const src = `describe('d', () => {\n  it('a', () => {\n    go();\n  });\n  // ${RUNS_BEFORE} the upload\n  it('b', () => {});\n});\n`;
    expect(found(src)).toEqual(['SV004:5']);
  });

  it('still flags a title', () => {
    expect(found(`it('${RUNS_BEFORE} the login', () => {});\n`)).toEqual([
      'SV004:1',
    ]);
  });

  it('reads a pytest body the same way, and keeps docstrings', () => {
    const py = (line: string) =>
      `def test_a():\n    ${line}\n    assert go()\n`;
    expect(found(py(`# ${RUNS_BEFORE} the upload`), 'test_a.py')).toEqual([]);
    expect(found(py(`"""${MUST_RUN} login."""`), 'test_a.py')).toEqual([
      'SV004:2',
    ]);
  });
});

describe('SV004 on a title where a run is a thing (#2096)', () => {
  // `@` is `run`: this file's own text must not order tests.
  const spell = (text: string) => text.replaceAll('@', 'run');
  const title = (text: string) => found(`it('${spell(text)}', () => {});\n`);

  it.each([
    'suffixes a sharded @ before the extension',
    'treats a task @ after its deadline as current',
    'an aborted @ after midnight is kept',
  ])('ignores %s', (text) => {
    expect(title(text)).toEqual([]);
    expect(found(`test("${spell(text)}", f);\n`)).toEqual([]);
  });

  it.each([
    // The verb, and orders in so many words.
    'the login must @ before the checkout',
    'a login @s before the checkout',
    'a login must @ before the checkout',
    'a login should @ before the checkout',
    'login and setup @ before the checkout',
    'a sharded @ before the end, then must @ after login',
    'a sharded @ before the end, @ning after the login',
    // A run that this test needs, or that names another test.
    'needs a login @ before the checkout',
    'depends on a seed @ after the reset',
    'a login @ before this',
    'a login @ before every other',
    'a smoke test @ before the checkout',
    'a @ after the login suite',
    'treats a task @ after its last fire as current',
    'a second @ after the reset',
    'the next step, a @ after the reset',
    '01 a @ before the login',
    'step 2: a @ before the login',
  ])('still flags %s', (text) => {
    expect(title(text)).toEqual(['SV004:1']);
  });

  it('still flags the same words in a comment or a docstring', () => {
    const noun = spell('a sharded @ before the extension');
    expect(found(`// ${noun}\n`)).toEqual(['SV004:1']);
    expect(found(`"""${noun}"""\n`, 'test_a.py')).toEqual(['SV004:1']);
  });
});
