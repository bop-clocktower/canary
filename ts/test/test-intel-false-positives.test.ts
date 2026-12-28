/**
 * canary's test-intelligence tools, run on canary's own tests (#1751, #1365).
 *
 * A harness-audit ran `review-test` and `vacuity-check` over this repo and
 * found shapes that fire on correct code often enough that a reader learns to
 * skip the output. Each block below pins one of those shapes as a regression,
 * and pairs it with the true positive the fix must keep. A fix that silences
 * the real finding is worse than the false positive it removed.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { StaticLinter, type LintFinding } from '../src/core/static-linter.js';
import { scanVacuity } from '../src/core/vacuity-scanner.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

function lint(name: string, content: string): LintFinding[] {
  project = makeProject({ [name]: content });
  return new StaticLinter().lint(`${project.root}/${name}`);
}

function rulesAt(findings: LintFinding[], rule: string): number[] {
  return findings.filter((f) => f.rule === rule).map((f) => f.line);
}

function vacuity(files: Record<string, string>, name: string) {
  project = makeProject(files);
  return scanVacuity(`${project.root}/${name}`);
}

function vac002(r: ReturnType<typeof scanVacuity>): string[] {
  return r.findings.filter((f) => f.rule === 'VAC-002').map((f) => f.test);
}

describe('review-test selector rules read only a locator call argument', () => {
  it('ignores a selector inside a string that is itself the test input', () => {
    const findings = lint(
      'a.spec.ts',
      [
        `it('heals', () => {`,
        `  expect(f("page.locator('.btn')")).toBe(1);`,
        `  expect(g('await page.locator("#id").click();')).toBe(1);`,
        `  expect(h("page.locator('//div[@id]')")).toBe(1);`,
        `});`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-001')).toEqual([]);
    expect(rulesAt(findings, 'LINT-002')).toEqual([]);
    expect(rulesAt(findings, 'LINT-003')).toEqual([]);
  });

  it('still flags a brittle selector passed straight to a locator call', () => {
    const findings = lint(
      'b.spec.ts',
      [
        `test('x', async ({ page }) => {`,
        `  await page.locator('.btn').click();`,
        `  await page.locator("#submit").click();`,
        `  await page.locator('//div[@id]').click();`,
        `  await page.locator( '.spaced' ).click();`,
        `  expect(1).toBe(1);`,
        `});`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-001')).toEqual([2, 5]);
    expect(rulesAt(findings, 'LINT-002')).toEqual([3]);
    expect(rulesAt(findings, 'LINT-003')).toEqual([4]);
  });

  it('does not tell a DOM-emulation unit test to use getByRole for querySelector', () => {
    const findings = lint(
      'panel.test.ts',
      [
        // Split so vitest does not read this file's own environment pragma.
        `// @vitest-` + `environment happy-dom`,
        `it('draws', () => {`,
        `  expect(root.querySelector('.big')!.textContent).toBe('99%');`,
        `});`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-001')).toEqual([]);
  });

  it('still flags querySelector outside a DOM-emulation unit test', () => {
    const findings = lint(
      'dom.spec.ts',
      [
        `it('draws', () => {`,
        `  expect(document.querySelector('.big')).toBeTruthy();`,
        `});`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-001')).toEqual([2]);
  });

  it('still flags querySelector when Testing Library offers getByRole', () => {
    const findings = lint(
      'tl.test.ts',
      [
        `// @vitest-` + `environment jsdom`,
        `import { screen } from '@testing-library/dom';`,
        `it('draws', () => {`,
        `  expect(document.querySelector('.big')).toBeTruthy();`,
        `});`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-001')).toEqual([4]);
  });
});

describe('review-test LINT-006 follows a same-file assertion helper', () => {
  it('credits a test whose only statement calls a helper that asserts', () => {
    const findings = lint(
      'c.test.ts',
      [
        `describe('abstains', () => {`,
        `  const abstains = (n: number, rule: RegExp) => {`,
        `    const r = fit(n);`,
        `    expect(r.reasons.join('\\n')).toMatch(rule);`,
        `  };`,
        `  it('on few sizes', () =>`,
        `    abstains(3, /4 distinct sizes/));`,
        `  it('on a poor fit', () => abstains(4, /R2/));`,
        `});`,
        `function check(v: number) {`,
        `  expect(v).toBeGreaterThan(0);`,
        `}`,
        `it('via a function helper', () => { check(1); });`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-006')).toEqual([]);
  });

  it('bounds a semicolon-free helper at the next declaration', () => {
    // No `;` and no continuation: the helper's body ends where the next
    // declaration begins, so `noop` does not inherit `check`'s expect.
    const findings = lint(
      'e.test.ts',
      [
        `const check = (v: number) => expect(v).toBe(1)`,
        `const noop = (v: number) => v`,
        `it('checks', () => check(1))`,
        `it('only runs', () => noop(1))`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-006')).toEqual([4]);
  });

  it('still flags a test whose helper never asserts', () => {
    const findings = lint(
      'd.test.ts',
      [
        `const run = (n: number) => {`,
        `  fit(n);`,
        `};`,
        `it('runs', () => run(3));`,
        `it('asserts', () => { expect(fit(1)).toBe(1); });`,
      ].join('\n'),
    );
    expect(rulesAt(findings, 'LINT-006')).toEqual([4]);
  });
});

describe('cassandra VAC-002 binds a dynamic import of a script handle (#1365)', () => {
  const HEAD = [
    `import { join } from 'node:path';`,
    `import { pathToFileURL } from 'node:url';`,
    `import { runCapture } from './subprocess-testkit.js';`,
    `const SCRIPT_URL = pathToFileURL(`,
    `  join(__dirname, '..', 'scripts', 'install-siren.mjs'),`,
    `).href;`,
  ].join('\n');

  it('credits a target destructured from `(await import(SCRIPT_URL))`', () => {
    const src = [
      HEAD,
      `const {`,
      `  schedulerStatus,`,
      `  LABEL,`,
      `} = (await import(SCRIPT_URL)) as SirenModule;`,
      `const status = (a: object) => schedulerStatus(a) as Status;`,
      `it('reports dark', () => { expect(status({}).ok).toBe(false); });`,
      `it('names the label', () => { expect(LABEL).toMatch(/siren/); });`,
      `it('never calls it', () => { expect(1 + 1).toBe(2); });`,
    ].join('\n');
    const r = vacuity({ 'a.test.ts': src }, 'a.test.ts');
    expect(vac002(r)).toEqual(['never calls it']);
  });

  it('credits a module assigned from `await import(LIB)` and `import(pathToFileURL(SCRIPT).href)`', () => {
    const src = [
      `import { join } from 'node:path';`,
      `import { pathToFileURL } from 'node:url';`,
      `const LIB = pathToFileURL(join(ROOT, 'lib', 'route-labels.mjs')).href;`,
      `const SCRIPT = join(ROOT, 'scripts', 'schedule.mjs');`,
      `const lib = (await import(LIB)) as RouteLabelsModule;`,
      `const mod = (await import(pathToFileURL(SCRIPT).href)) as Module;`,
      `let late: Module;`,
      `beforeAll(async () => { late = await import(LIB); });`,
      `it('routes', () => { expect(lib.route('x')).toBe('adr'); });`,
      `it('schedules', () => { expect(mod.stale(1)).toBe(false); });`,
      `it('late-bound', () => { expect(late.route('y')).toBe('pr'); });`,
      `it('never calls it', () => { expect([1].length).toBe(1); });`,
    ].join('\n');
    const r = vacuity({ 'b.test.ts': src }, 'b.test.ts');
    expect(vac002(r)).toEqual(['never calls it']);
  });

  it('does not treat an import of a non-script handle as first-party', () => {
    const src = [
      `import { save } from './store.js';`,
      `const NAME = 'node:fs';`,
      `const fsMod = await import(NAME);`,
      `it('reads fs only', () => { expect(fsMod.existsSync('x')).toBe(false); });`,
      `it('saves', () => { expect(save(1)).toBe(1); });`,
    ].join('\n');
    const r = vacuity({ 'c.test.ts': src }, 'c.test.ts');
    expect(vac002(r)).toEqual(['reads fs only']);
  });
});

describe('cassandra VAC-002 abstains when the only first-party import is a testkit', () => {
  it('records a named skip instead of 20 findings on a workflow-lint suite', () => {
    const src = [
      `import { load } from 'js-yaml';`,
      `import { advisoryEntries } from './required-checks-testkit.js';`,
      `it('checks out base only', () => {`,
      `  expect(load(WORKFLOW).jobs.scan.steps[0].with).toBeUndefined();`,
      `});`,
      `it('lists the advisory entries', () => {`,
      `  expect(advisoryEntries()).toContain('x');`,
      `});`,
    ].join('\n');
    const r = vacuity({ 'leak.test.ts': src }, 'leak.test.ts');
    expect(vac002(r)).toEqual([]);
    expect(r.checked).toBe(2);
    // Only the YAML-only test had a finding to divert; it is named, not dropped.
    const kit = r.skipped?.filter((s) => /testkit/.test(s.reason)) ?? [];
    expect(kit.map((s) => s.name)).toEqual([
      expect.stringContaining('checks out base only'),
    ]);
  });

  it('still infers from a real module imported alongside a testkit', () => {
    const src = [
      `import { advisoryEntries } from './required-checks-testkit.js';`,
      `import { save } from '../src/store.js';`,
      `it('saves', () => { expect(save(1)).toBe(1); });`,
      `it('reads yaml only', () => { expect(load(Y)).toBeTruthy(); });`,
    ].join('\n');
    const r = vacuity({ 'mixed.test.ts': src }, 'mixed.test.ts');
    expect(vac002(r)).toEqual(['reads yaml only']);
  });
});

describe('cassandra VAC-002 follows a namespace import through describe.each', () => {
  const SRC = [
    `import * as blackhawkCopy from '../a/string-literals.mjs';`,
    `import * as savantCopy from '../b/string-literals.mjs';`,
    `describe.each([`,
    `  ['canary-blackhawk copy', blackhawkCopy],`,
    `  ['canary-savant copy', savantCopy],`,
    `])('%s', (_name, mod) => {`,
    `  const { stringLiteralRanges, inStringLiteral } = mod as {`,
    `    stringLiteralRanges: (line: string) => Array<[number, number]>;`,
    `    inStringLiteral: (r: Array<[number, number]>, i: number) => boolean;`,
    `  };`,
    `  const ranges = (line: string) => {`,
    `    return stringLiteralRanges(line);`,
    `  };`,
    `  it('returns no ranges for a quote-free line', () => {`,
    `    expect(ranges('abc')).toEqual([]);`,
    `  });`,
    `  it('checks membership', () => {`,
    `    expect(inStringLiteral([[0, 1]], 0)).toBe(true);`,
    `  });`,
    `  it('only reads the label', () => {`,
    `    expect(_name.length).toBeGreaterThan(0);`,
    `  });`,
    `});`,
  ].join('\n');

  it('credits a test reaching the module through the each parameter', () => {
    const r = vacuity({ 'sl.test.ts': SRC }, 'sl.test.ts');
    expect(vac002(r)).toEqual(['only reads the label']);
  });
});

describe('VAC-002 script handles are path expressions only (#1231 shape B)', () => {
  const SPAWNS = `import { execFileSync } from 'node:child_process';\n`;

  it('does not read a call given a file name as a script handle', () => {
    // The parser under test lives in the test file. `found` was the only
    // "target", so every test that did not name `found` was accused.
    const r = vacuity(
      {
        'guard.test.ts': [
          SPAWNS,
          `const tracked = () => execFileSync('git', ['ls-files']);`,
          `function findCalls(path, text) { return text.split(path); }`,
          `it('finds two', () => {`,
          `  const found = findCalls('x.sh', 'sync --apply');`,
          `  expect(found).toHaveLength(2);`,
          `});`,
          `const wrapper = tracked().find((p) => p === 'scripts/sync.mjs');`,
          `it('finds none', () => {`,
          `  expect(findCalls('x.yml', 'reconcile')).toHaveLength(0);`,
          `});`,
        ].join('\n'),
      },
      'guard.test.ts',
    );
    expect(vac002(r)).toEqual([]);
  });

  it.each([
    [`'scripts/cli.mjs'`, 'cli'],
    [`join(ROOT, 'scripts', 'cli.mjs')`, 'cli'],
    [`path.resolve(ROOT, 'cli.mjs'); // the bin`, 'cli'],
    [`ROOT + '/cli.mjs'`, 'cli'],
    [`process.env.CLI ?? join(ROOT, 'cli.mjs')`, 'cli'],
    [`fileURLToPath(new URL('../cli.mjs', import.meta.url))`, 'cli'],
    [`pathToFileURL(join(ROOT, 'cli.mjs')).href`, 'cli'],
    [`(tool: string) => path.join(ROOT, tool, 'cli.mjs')`, `cli('a')`],
    [`path.posix.join(ROOT, 'cli.mjs')`, 'cli'],
    [`realpathSync(path.join(ROOT, 'cli.mjs'))`, 'cli'],
    [`path.join(ROOT, 'cli.mjs') as unknown as string`, 'cli'],
    [`String(new URL('./cli.mjs', import.meta.url))`, 'cli'],
    [`import.meta.resolve('./cli.mjs')`, 'cli'],
    [`WIN ? 'a.mjs' : 'b.mjs'`, 'cli'],
    [`process.env['CLI'] ?? 'cli.mjs'`, 'cli'],
    [`[ROOT, 'cli.mjs'].join('/')`, 'cli'],
  ])('still binds %s, and still flags a test that skips it', (rhs, use) => {
    const r = vacuity(
      {
        'cli.test.ts': [
          SPAWNS,
          `const cli = ${rhs}`,
          `it('runs', () => { expect(execFileSync(${use})).toBe('ok'); });`,
          `it('adds', () => { expect(sum(1, 1)).toBe(2); });`,
        ].join('\n'),
      },
      'cli.test.ts',
    );
    expect(vac002(r)).toEqual(['adds']);
  });
});

describe('VAC-002 credits a script handed to a same-file helper (#1231)', () => {
  const suite = (helper: string, blocks: string[]) =>
    vacuity(
      {
        'hooks.test.ts': [
          `import { spawnSync } from 'node:child_process';`,
          `import { readAll } from './read-all.js';`,
          helper,
          `it('reads', () => { expect(readAll()).toBe('x'); });`,
          `it('blocks', () => {`,
          ...blocks,
          `});`,
          `it('adds', () => { expect(1 + 1).toBe(2); });`,
        ].join('\n'),
      },
      'hooks.test.ts',
    );

  it.each([
    [
      'launches it',
      `const run = (args) => spawnSync(process.execPath, args);`,
      `const res = run([join(HOOKS, 'guard.js')]);`,
    ],
    [
      'launches it one helper down',
      `const go = (args) => spawnSync('node', args);\nconst run = (args) => go(args);`,
      `const res = run([join(HOOKS, 'guard.js')]);`,
    ],
    [
      'builds the path a launch is then given',
      `const at = (name) => join(HOOKS, name);\nconst cli = at('guard.js');`,
      `const argv = [cli];\nconst res = spawnSync(process.execPath, argv);`,
    ],
    [
      'finds the directory',
      `const dir = (name) => join(HOOKS, name);\nconst cli = dir('a') + '/guard.js';`,
      `const res = spawnSync(process.execPath, [cli]);`,
    ],
  ])('when the helper %s', (_name, helper, body) => {
    const r = suite(helper, [body, `expect(res.status).toBe(2);`]);
    expect(vac002(r)).toEqual(['adds']);
  });

  const AT = `const at = (name) => join(HOOKS, name);`;
  it.each([
    [
      'one launch of several is given it',
      `${AT}\nconst cli = at('guard.js');`,
      [`spawnSync('git', ['init']);`, `const res = spawnSync('node', [cli]);`],
    ],
    [
      'the literal follows the helper call',
      `${AT}\nconst cli = at('a') + '/guard.js';`,
      [`spawnSync('git', ['init']);`, `const res = statSync(cli);`],
    ],
    [
      'the helper call is only part of the path',
      `${AT}\nconst cli = ROOT + at('guard.js');`,
      [`spawnSync('git', ['init']);`, `const res = statSync(cli);`],
    ],
    [
      'the function is not declared in the file',
      `const cli = realpathSync('guard.js');`,
      [`spawnSync('git', ['init']);`, `const res = statSync(cli);`],
    ],
  ])('keeps the handle when %s', (_name, head, body) => {
    const r = suite(head, [...body, `expect(res.status).toBe(2);`]);
    expect(vac002(r)).toEqual(['adds']);
  });

  it('does not read an awaited parser result as a handle', () => {
    const r = suite(
      `const git = () => spawnSync('git', ['init']);\nconst parse = async (name, text) => [name, text];`,
      [
        `const found = await parse('x.sh', 'text');`,
        `expect(found).toHaveLength(2);`,
      ],
    );
    expect(vac002(r)).toEqual(['blocks', 'adds']);
  });
});

describe('VAC-002 follows a named describe.each table (#1231 shape C)', () => {
  const scanRows = (table: string) =>
    vacuity(
      {
        'rows.test.ts': [
          `import { scan as scanA } from './a.js';`,
          `import { scan as scanB } from './b.js';`,
          table,
          `const linesOf = (scan, text) => scan(text).map((f) => f.line);`,
          `describe.each(ROWS)('%s', (label, scan, text) => {`,
          `  it('scans', () => { expect(linesOf(scan, text)).toEqual([1]); });`,
          `  it('has a label', () => { expect(label).toBe(text); });`,
          `});`,
        ].join('\n'),
      },
      'rows.test.ts',
    );

  it.each([
    [
      'typed, with a commented header row',
      `const ROWS: Array<[string, Scan, string]> = [\n  // [label, scan, text]\n  ['a', scanA as Scan, 'x'],\n  ['b', scanB as Scan, 'y'],\n];`,
    ],
    [
      'as const',
      `const ROWS = [['a', scanA, 'x'], ['b', scanB, 'y']] as const;`,
    ],
  ])('binds only the target column: %s', (_shape, table) => {
    expect(vac002(scanRows(table))).toEqual(['has a label']);
  });

  it.each([
    ['named', `const ROWS = [['a', scan('a')]];\nit.each(ROWS)`],
    ['inline', `it.each([['a', scan('a')]])`],
  ])('binds a %s table only inside its own callback', (_shape, head) => {
    const src = [
      `import { scan } from './a.js';`,
      `${head}('uses %s', (label, value) => { // :)`,
      `  expect(value).toBeDefined();`,
      `});`,
      `it('vacuous', () => { const value = 2; expect(value).toBe(2); });`,
    ].join('\n');
    const r = vacuity({ 'own.test.ts': src }, 'own.test.ts');
    expect(vac002(r)).toEqual(['vacuous']);
  });

  it('scopes each of two tables, and a test above them', () => {
    const src = [
      `import { scan } from './a.js';`,
      `it('early', () => { const value = 2; expect(value).toBe(2); });`,
      // Ends `early`: an `it.each` is not yet read as a boundary (#1703).
      `it('plain', () => { expect(scan('c')).toBe(1); });`,
      `const ROWS = [[scan('a')]];`,
      `it.each(ROWS)('one', (value) => { expect(value).toBeDefined(); });`,
      `it.each([[scan('b')]])('two', (other) => { expect(other).toBe(1); });`,
      `describe.each( ROWS )('d', (value) => {`,
      `  it('inner', () => { expect(value).toBe(1); });`,
      `});`,
    ].join('\n');
    const r = vacuity({ 'scope.test.ts': src }, 'scope.test.ts');
    expect(vac002(r)).toEqual(['early']);
  });

  it('reads the nearest table when two share a name', () => {
    const block = (rows: string, title: string) =>
      `describe('${title}', () => {\n  const ROWS = ${rows};\n  describe.each(ROWS)('x', (a, b) => {\n    it('${title} test', () => { expect(a).toBe(b); });\n  });\n});`;
    const src = [
      `import { scan } from './a.js';`,
      block('[[scan, 1]]', 'one'),
      block('[[1, 1]]', 'two'),
    ].join('\n');
    const r = vacuity({ 'two.test.ts': src }, 'two.test.ts');
    expect(vac002(r)).toEqual(['two test']);
  });

  it('binds nothing when the named table holds no target', () => {
    const r = scanRows(`const ROWS = [['a', 1, 'x']];`);
    expect(vac002(r)).toEqual(['scans', 'has a label']);
  });
});
