/**
 * Shapes cassandra used to report on tests that do prove their claim. Every
 * group carries a control that must still be reported: a fix that merely
 * silenced the rule would pass the first half of each and fail the second.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { scanVacuity } from '../src/core/vacuity-scanner.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

function scan(content: string, name = 'a.test.ts') {
  project = makeProject({ [name]: content });
  return scanVacuity(`${project.root}/${name}`);
}

/** `rule test-name` per finding, so a failure names the test it is about. */
function found(content: string, name?: string): string[] {
  return scan(content, name).findings.map((f) => `${f.rule} ${f.test}`);
}

const IMPORTS = `import { it, expect, describe } from 'vitest';\nimport { save, load } from './store.js';\n`;

describe('VAC-003: a throwing query is a positive observation (#1364)', () => {
  const withQuery = (query: string) =>
    IMPORTS +
    `it('q', async () => {\n  save(1);\n  ${query}\n  expect(screen.queryByTestId('modal')).toBeNull();\n});\n`;

  it.each([
    `await screen.findByTestId('banner');`,
    `await screen.findAllByRole('row');`,
    `screen.getByText('saved');`,
    `const all = getAllByLabelText('name');`,
    `await waitFor(() => screen.getByText('saved'));`,
  ])('clears a test that runs %s', (query) => {
    expect(found(withQuery(query))).toEqual([]);
  });

  it.each([
    // Not Testing Library queries: a repository lookup returns, never throws.
    `repo.getById(1);`,
    `repo.getByEmail('a@b.c');`,
    // Never awaited, so its rejection cannot fail this test.
    `screen.findByTestId('banner');`,
    `screen.queryByTestId('banner');`,
  ])('still reports a test whose only extra line is %s', (line) => {
    expect(found(withQuery(line))).toEqual(['VAC-003 q']);
  });

  it('does not credit a Playwright locator, which is lazy and never throws', () => {
    const body = `  save(1);\n  page.getByText('saved');\n  expect(ledger).toBeNull();\n});\n`;
    expect(
      found(IMPORTS + `it('lazy', async ({ page }) => {\n${body}`),
    ).toEqual(['VAC-003 lazy']);
  });
});

describe('VAC-003: a negated absence is a presence check (#1364)', () => {
  const asserting = (line: string) =>
    IMPORTS + `it('p', () => {\n  save(1);\n  ${line}\n});\n`;

  it.each([
    `expect(screen.queryByTestId('x')).not.toBeNull();`,
    `expect(ledger).not.toBeUndefined();`,
    `expect(ledger).not.toBe(null);`,
    `expect(rows).not.toEqual([]);`,
    `expect(rows).not.toHaveLength(0);`,
    `expect(out).not.toBe('');`,
  ])('reads %s as presence', (line) => {
    expect(found(asserting(line))).toEqual([]);
  });

  it.each([
    `expect(ledger).not.toBeDefined();`,
    `expect(spy).not.toHaveBeenCalled();`,
    `expect(out).not.toBe('secret');`,
    `expect(rows).not.toEqual([1]);`,
  ])('still reads %s as absence', (line) => {
    expect(found(asserting(line))).toEqual(['VAC-003 p']);
  });

  it('hands a self-built subject to VAC-005 instead of losing it', () => {
    const src = `it('b', () => {\n  const subs = [1];\n  save(subs);\n  expect(subs).not.toBeNull();\n});\n`;
    expect(found(IMPORTS + src)).toEqual(['VAC-005 b']);
  });
});

describe('VAC-003: a guard beside a test that proves the target runs (#1363)', () => {
  const guard = `  it('refuses', () => {\n    save(0);\n    expect(credit).not.toHaveBeenCalled();\n  });\n`;
  const proof = `  it('credits', () => {\n    expect(save(1)).toBe(1);\n  });\n`;

  it('skips the guard, and marks the skip so it can be audited', () => {
    const r = scan(
      IMPORTS + `describe('credit', () => {\n${proof}${guard}});\n`,
    );
    expect(r.findings).toEqual([]);
    expect(r.checked).toBe(2);
    expect(r.skipped).toEqual([
      expect.objectContaining({
        name: expect.stringContaining('VAC-003 (refuses)'),
        sibling_positive: true,
      }),
    ]);
  });

  it('works when the proof comes after the guard, and at the top level', () => {
    expect(found(IMPORTS + guard + proof)).toEqual([]);
  });

  it('reads the callback of describe.each as the suite', () => {
    const src = `describe.each([1, 2])('n %s', () => {\n${proof}${guard}});\n`;
    expect(found(IMPORTS + src)).toEqual([]);
  });

  const sibling = (body: string) =>
    IMPORTS +
    `describe('credit', () => {\n  it('sib', () => {\n    ${body}\n  });\n${guard}});\n`;

  it.each([
    ['exercises a different target', `expect(load(1)).toBe(1);`],
    ['never names the target', `expect(1 + 1).toBe(2);`],
    ['only names it in a comment', `expect(two).toBe(2); // save(1)`],
    ['asserts only trivial presence', `expect(save(1)).toBeDefined();`],
    ['asserts nothing', `save(1);`],
  ])('still reports the guard when the sibling %s', (_label, body) => {
    expect(found(sibling(body))).toContain('VAC-003 refuses');
  });

  it('does not match two tests by a local name they happen to share', () => {
    const src =
      `describe('d', () => {\n` +
      `  it('sib', () => {\n    const r = load(1);\n    expect(r).toBe(1);\n  });\n` +
      `  it('refuses', () => {\n    const r = save(1);\n    use(r);\n    expect(credit).not.toHaveBeenCalled();\n  });\n});\n`;
    expect(found(IMPORTS + src)).toEqual(['VAC-003 refuses']);
  });

  it('does not take the proof from another describe', () => {
    const src = `describe('a', () => {\n${proof}});\ndescribe('b', () => {\n${guard}});\n`;
    expect(found(IMPORTS + src)).toEqual(['VAC-003 refuses']);
  });

  it('does not take the proof from a skipped test, which never runs', () => {
    const src = `describe('a', () => {\n${proof.replace('it(', 'it.skip(')}${guard}});\n`;
    expect(found(IMPORTS + src)).toEqual(['VAC-003 refuses']);
  });
});

describe('VAC-002: type-level tests (#1366)', () => {
  const MIXED = `import { it, expect, expectTypeOf } from 'vitest';\nimport { type Props, save } from './store.js';\n`;

  it.each([
    `const p = { a: 1 } satisfies Props;\n  expectTypeOf(p).toMatchTypeOf<Props>();`,
    `expectTypeOf<Props>().toHaveProperty('a');`,
    `assertType<Props>({ a: 1 });`,
  ])('abstains, with the reason, on %s', (body) => {
    const r = scan(MIXED + `it('t', () => {\n  ${body}\n});\n`);
    expect(r.findings).toEqual([]);
    expect(r.skipped?.map((s) => s.reason).join()).toContain('type-level test');
  });

  it('still reports a runtime test that only annotates with the type', () => {
    const src = `it('t', () => {\n  const p: Props = { a: 1 };\n  expect(p.a).toBe(1);\n});\n`;
    expect(found(MIXED + src)).toEqual(['VAC-002 t']);
  });
});

describe('test enumeration: a call written in a block comment (#1367)', () => {
  it('does not count a phantom test, or let it cut a real body short', () => {
    const r = scan(
      IMPORTS +
        `it('real', () => {\n  /*\n   finish reading it ("Done" next)\n  */\n  expect(save(1)).toBe(1);\n});\n` +
        `/* and test ('inline') here */\n`,
    );
    expect(r.checked).toBe(1);
    expect(r.findings).toEqual([]);
  });

  it('keeps tests that follow a comment opener inside a string or regex', () => {
    const r = scan(
      IMPORTS +
        `const glob = 'src/**/*.ts';\nconst re = /[/*]/g;\n` +
        `it('one', () => {\n  expect(save(1)).toBe(1);\n});\n/* end */\n` +
        `it('two', () => {\n  expect(save(2)).toBe(2);\n});\n`,
    );
    expect(r.checked).toBe(2);
  });
});

describe('VAC-002: a target wired up in a setup hook (#1388)', () => {
  const file = (setup: string, test: string) =>
    `import { beforeEach, expect, it } from 'vitest';\nimport { routes, reset } from './routes.js';\n` +
    `let app: App;\nlet count: number;\n${setup}\n` +
    `const replay = (a: App) => a.inject({ url: '/replay' });\n` +
    `it('t', async () => {\n  ${test}\n});\n`;
  const BUILD = `async function build() {\n  const a = Fastify();\n  await a.register(routes);\n  return a;\n}\n`;
  const DRIVE = `const res = await replay(app);\n  expect(res.statusCode).toBe(200);`;

  it.each([
    [
      'through a builder helper',
      `${BUILD}beforeEach(async () => { app = await build(); });`,
    ],
    [
      'directly in the hook',
      `beforeEach(async () => {\n  app = Fastify();\n  await app.register(\n    routes,\n  );\n});`,
    ],
    [
      'by passing the app to the target',
      `beforeEach(() => {\n  app = Fastify();\n  routes(app);\n});`,
    ],
    [
      'without semicolons',
      `beforeAll(async () => {\n  app = Fastify()\n  await app.register(routes)\n})`,
    ],
  ])('counts driving the app as reaching the target: %s', (_label, setup) => {
    expect(found(file(setup, DRIVE))).toEqual([]);
  });

  const HOOK = `beforeEach(async () => {\n  app = Fastify();\n  await app.register(routes);\n  count = 0;\n});`;

  it('still reports a test that never touches what the hook built', () => {
    expect(found(file(HOOK, `const x = 1;\n  expect(x).toBe(1);`))).toEqual([
      'VAC-002 t',
    ]);
  });

  it('does not credit an unrelated name the same hook resets', () => {
    expect(found(file(HOOK, `expect(count).toBe(0);`))).toEqual(['VAC-002 t']);
  });

  it('does not credit an app the hook never wires to the target', () => {
    const hook = `beforeEach(() => {\n  app = Fastify();\n  reset();\n});`;
    expect(found(file(hook, DRIVE))).toEqual(['VAC-002 t']);
  });
});
