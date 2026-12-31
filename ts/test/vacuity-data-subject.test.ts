/**
 * #1231 shape A: a test about a tracked file, judged against an import that
 * only another test in the same file uses. Import inference has nothing to say
 * about it, so VAC-002/VAC-003 abstain and count a skip. Each group has a
 * control that must still be reported.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { scanVacuity } from '../src/core/vacuity-scanner.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

const HEAD =
  `import { it, expect, describe } from 'vitest';\n` +
  `import { readFileSync, existsSync, writeFileSync } from 'node:fs';\n` +
  `import { execFileSync } from 'node:child_process';\n` +
  `import { save } from './store.js';\n` +
  `it('saves', () => { expect(save(1)).toBe(1); });\n`;

function scan(tests: string) {
  project = makeProject({ 'a.test.ts': HEAD + tests });
  return scanVacuity(`${project.root}/a.test.ts`);
}

const rules = (tests: string) => scan(tests).findings.map((f) => f.rule);

describe('VAC-002/VAC-003: a test whose subject is a tracked file', () => {
  it.each([
    [
      'reads the file in the body',
      `it('t', () => { const y = readFileSync(P, 'utf8'); expect(y).not.toContain('x'); });\n`,
    ],
    [
      'reads it at module scope',
      `const wf = JSON.parse(readFileSync(P, 'utf8'));\n` +
        `it('t', () => { expect(wf.on).not.toBeDefined(); });\n`,
    ],
    [
      'reads it through helpers',
      `function read(f: string) { return readFileSync(f, 'utf8'); }\n` +
        `const load = (f: string) => JSON.parse(read(f));\n` +
        `it('t', () => { expect(load(P).name).toBe('x'); });\n`,
    ],
    [
      'asks git',
      `it('t', () => { const out = execFileSync('git', ['ls-files']); expect(String(out)).not.toContain('.env'); });\n`,
    ],
    [
      'reads a table filled by a loop over a read',
      `const cases: string[] = [];\n` +
        `for (const f of readdirSync(DIR)) { cases.push(f); }\n` +
        `it('t', () => { expect(cases).not.toContain('x'); });\n`,
    ],
    [
      'reads a table a helper fills inside that loop',
      `const cases: string[] = [];\n` +
        `function keep(f: string) { cases.push(f); }\n` +
        `for (const f of readdirSync(DIR)) keep(f);\n` +
        `it('t', () => { expect(cases).not.toContain('x'); });\n`,
    ],
    [
      'reads it in an .each table',
      `const names = readdirSync(DIR);\n` +
        `it.each(names)('t %s', (n) => { expect(n).not.toBe('x'); });\n`,
    ],
    [
      'shares a local name with a helper that writes',
      `function tmp() { const dir = mkdtempSync('x'); return dir; }\n` +
        `it('t', () => { const dir = P; expect(readdirSync(dir)).not.toContain('x'); });\n`,
    ],
    [
      'mocks fs but keeps the real one',
      `vi.mock('node:fs', async (importOriginal) => await importOriginal());\n` +
        `it('t', () => { expect(readFileSync(P, 'utf8')).toContain('x'); });\n`,
    ],
  ])('abstains and says so when it %s', (_how, tests) => {
    const r = scan(tests);
    expect(r.findings).toEqual([]);
    expect(r.skipped?.map((s) => s.reason)).toEqual([
      expect.stringMatching(/reads repository files/),
    ]);
  });

  it.each([
    ['reads nothing', `it('t', () => { expect(1 + 1).toBe(2); });\n`],
    [
      'writes the file it reads',
      `it('t', () => { writeFileSync(P, 'x'); expect(readFileSync(P, 'utf8')).toBe('x'); });\n`,
    ],
    [
      'writes through a helper',
      `const put = () => writeFileSync(P, 'x');\n` +
        `it('t', () => { put(); expect(readFileSync(P, 'utf8')).toBe('x'); });\n`,
    ],
    [
      'only probes that a path is absent',
      `it('t', () => { run(); expect(existsSync(P)).toBe(false); });\n`,
    ],
    [
      'reads a temp dir a hook wrote',
      `let dir: string;\n` +
        `beforeEach(() => { dir = mkdtempSync('x'); });\n` +
        `it('t', () => { expect(readFileSync(join(dir, 'a'), 'utf8')).toBe('x'); });\n`,
    ],
    [
      'sets up a mocked fs and calls nothing',
      `vi.mock('node:fs');\n` +
        `it('t', () => { vi.mocked(readFileSync).mockReturnValue('{}'); expect(1).toBe(1); });\n`,
    ],
    [
      'deletes what it then lists',
      `it('t', () => { rmSync(out); expect(readdirSync(dir)).toEqual([]); });\n`,
    ],
  ])('still reports a test that %s', (_how, tests) => {
    expect(rules(tests)).toContain('VAC-002');
  });

  it("does not borrow a local from another test's read", () => {
    const tests =
      `it('a', () => { const doc = readFileSync(P, 'utf8'); expect(doc).toContain('x'); });\n` +
      `it('b', () => { const doc = 'x'; expect(doc).toBe('x'); });\n`;
    expect(scan(tests).findings.map((f) => `${f.rule} ${f.test}`)).toEqual([
      'VAC-002 b',
    ]);
  });

  it('does not borrow a local from inside a helper', () => {
    const tests =
      `function load() { const doc = readFileSync(P, 'utf8'); return doc; }\n` +
      `it('b', () => { const doc = 'x'; expect(doc).toBe('x'); });\n`;
    expect(rules(tests)).toContain('VAC-002');
  });

  it.each([
    [
      'a loop in another test',
      `it('a', () => {\n` +
        `  const names: string[] = [];\n` +
        `  for (const f of readdirSync(D)) names.push(f);\n` +
        `  expect(names).toContain('x');\n` +
        `});\n`,
    ],
    [
      'a sibling describe',
      `describe('one', () => {\n` +
        `  const names = readFileSync(P, 'utf8');\n` +
        `  it('a', () => { expect(names).toContain('x'); });\n` +
        `});\n`,
    ],
  ])('does not borrow a name the test declares from %s', (_from, other) => {
    const tests =
      other +
      `it('b', () => {\n` +
      `  const names = ['x'];\n` +
      `  expect(names).toContain('x');\n` +
      `});\n`;
    expect(scan(tests).findings.map((f) => `${f.rule} ${f.test}`)).toEqual([
      'VAC-002 b',
    ]);
  });

  it('still checks an annotated target', () => {
    const tests = `// @covers save\nit('t', () => { expect(readFileSync(P, 'utf8')).toBe('x'); });\n`;
    expect(rules(tests)).toEqual(['VAC-002']);
  });
});
