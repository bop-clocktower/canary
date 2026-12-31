/**
 * canary-cassandra — vacuous-test detection (#612).
 *
 * A vacuous test is one that PASSES WITHOUT PROVING ANYTHING: it has
 * assertions, it goes green, and it goes green identically against the bug it
 * was written to catch. Three shipped examples are recorded in #486, and all
 * three cleared every gate this repo had.
 *
 * The issue's accepted risk is the one that shapes this module: a test's
 * "declared target" is not declared anywhere, so inferring it is exactly the
 * heuristic tier STRATEGY.md distrusts. So the target rule carries an explicit
 * fidelity ladder — `annotated` (`@covers Symbol`) over `import-inferred` — and
 * a test whose target cannot be resolved at either tier is recorded as a SKIP
 * with its reason, never scanned-and-passed.
 *
 * The denominator contract is the point of the whole module, so it is asserted
 * first: a scan of zero tests must abstain, and a scan that found nothing must
 * still be able to say how many tests it read.
 */

import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { gateOutcome } from '../src/core/gate-result.js';
import {
  scanVacuity,
  type VacuityFinding,
} from '../src/core/vacuity-scanner.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

function scan(name: string, content: string) {
  project = makeProject({ [name]: content });
  return scanVacuity(`${project.root}/${name}`);
}

function rules(findings: readonly VacuityFinding[]): string[] {
  return findings.map((f) => f.rule);
}

const IMPORTS = `import { it, expect } from 'vitest';\nimport { save, load } from './store.js';\n`;

describe('the denominator', () => {
  it('abstains on a file with no tests at all', () => {
    // The whole class this module exists to detect is "green means nothing", so
    // it must not be able to produce a green from an empty read. `checked: 0`
    // routes through `gateOutcome`, which structurally refuses a pass line.
    const result = scan('a.test.ts', 'export const helper = 1;\n');
    expect(result.checked).toBe(0);
    const outcome = gateOutcome(result, 'advisory');
    expect(outcome.abstained).toBe(true);
    expect(outcome.summaryLine).toContain('this is not a pass');
  });

  it('abstains on an empty file', () => {
    const result = scan('a.test.ts', '');
    expect(result.checked).toBe(0);
    expect(gateOutcome(result, 'advisory').abstained).toBe(true);
  });

  it('reports the count of tests it read, not just the findings', () => {
    const result = scan(
      'a.test.ts',
      IMPORTS +
        `it('saves', () => { expect(save(1)).toBe(1); });\n` +
        `it('loads', () => { expect(load(1)).toBe(1); });\n`,
    );
    expect(result.checked).toBe(2);
    expect(result.findings).toEqual([]);
    expect(gateOutcome(result, 'advisory').abstained).toBe(false);
  });

  it('refuses to guess a framework it cannot parse', () => {
    // Same contract `frameworkForPath` already enforces: a guess that cannot be
    // told apart from a clean result is a false green. Zero findings from a
    // scanner that could not read the input is an abstention.
    const result = scan('notes.md', '# not a test file\n');
    expect(result.checked).toBe(0);
    expect(result.skipped?.[0]?.reason).toMatch(/no ruleset|cannot/i);
    expect(gateOutcome(result, 'advisory').abstained).toBe(true);
  });

  // A path that cannot be READ is the third zero, and the worst-shaped one: the
  // first cut let `readFileSync` throw, so the CLI printed a raw ENOENT stack
  // and — because the throw escaped the command handler rather than the exit
  // contract — exited **0**. A gate that cannot open its input and reports
  // success is the exact false-green this batch exists to remove.
  it('abstains on a path it cannot read, instead of throwing', () => {
    project = makeProject({ 'a.test.ts': '' });
    const result = scanVacuity(`${project.root}/missing.test.ts`);
    expect(result.checked).toBe(0);
    expect(result.skipped?.[0]?.reason).toMatch(
      /could not be read|ENOENT|read/i,
    );
    expect(gateOutcome(result, 'advisory').abstained).toBe(true);
  });

  it('abstains on a directory passed where a file was expected', () => {
    project = makeProject({ 'a.test.ts': '' });
    const result = scanVacuity(project.root);
    expect(result.checked).toBe(0);
    expect(result.skipped?.length).toBeGreaterThan(0);
  });

  it.each(['mjs', 'cjs', 'mts', 'cts'])(
    'reads a .%s suite rather than reporting zero tests',
    (ext) => {
      const result = scan(
        `a.test.${ext}`,
        IMPORTS + `it('saves', () => { expect(save(1)).toBe(1); });\n`,
      );
      expect(result.checked).toBe(1);
    },
  );
});

describe('VAC-001 — tautological assertion', () => {
  it.each([
    `expect(true).toBe(true);`,
    `expect(1).toBe(1);`,
    `expect('x').toBe('x');`,
    `expect(count).toBe(count);`,
    `expect([]).toEqual([]);`,
  ])('flags %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('proves nothing', () => {\n  save(1);\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-001');
  });

  // #1076 — the expected side used to be extracted with a paren-excluding
  // character class, so ANY parenthesised expected value made the match fail and
  // the line was silently passed over. The call form is the common shape in API
  // and integration suites (`res.status()`, `page.url()`), so the rule was
  // weakest exactly where it was needed most. Since #1233 only a BINDING on
  // both sides is a self-comparison; a member path is still one.
  it.each([
    `expect(res.body.code).toBe(res.body.code);`,
    `expect((res.body).code).toBe((res.body).code);`,
    `expect(res.items[0]).toEqual(res.items[0]);`,
  ])('flags the member-path self-comparison %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('proves nothing', () => {\n  const res = save(1);\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-001');
  });

  // The other direction: widening the extractor must not start flagging
  // comparisons whose two sides differ, nor negated ones — `expect(v).not.toBe(v)`
  // can only ever FAIL, so calling it "no implementation can fail it" would
  // invert the rule's own claim.
  it.each([
    `expect(x).toBe(save(1));`,
    `expect(save(1)).toBe(save(2));`,
    `expect(save(1)).not.toBe(save(1));`,
    `expect(res.status()).toBe(res.code());`,
  ])('does not flag %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('checks', () => {\n  const x = save(1);\n  const res = load(1);\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it.each(['assert True', 'assert 1 == 1', 'assert value == value'])(
    'flags the pytest form %s',
    (line) => {
      const r = scan(
        'test_a.py',
        `from store import save\n\ndef test_proves_nothing():\n    save(1)\n    ${line}\n`,
      );
      expect(rules(r.findings)).toContain('VAC-001');
    },
  );

  it('does not flag `assert False` — a deliberate unreachable marker', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_raises():\n    try:\n        save(None)\n        assert False\n    except ValueError:\n        assert True\n`,
    );
    // `assert True` in the except branch is still a tautology and still flagged;
    // the point is that `assert False` alone must not be, since it can only
    // ever fail.
    const lines = r.findings
      .filter((f) => f.rule === 'VAC-001')
      .map((f) => f.line);
    expect(lines).toEqual([8]);
  });

  it('does not flag a real comparison', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('saves', () => { expect(save(1)).toBe(2); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it('does not read a tautology out of fixture data', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('lints', () => {\n` +
        '  const src = `expect(true).toBe(true);`;\n' +
        `  expect(scan(src).length).toBe(1);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });
});

describe('VAC-002 — the declared target is never invoked', () => {
  it('flags a test that references no imported symbol', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('claims to save', () => {\n  const row = { id: 1 };\n  expect(row.id).toBe(1);\n});\n`,
    );
    const f = r.findings.filter((x) => x.rule === 'VAC-002');
    expect(f).toHaveLength(1);
    expect(f[0]!.fidelity).toBe('import-inferred');
  });

  it('does not flag a test that calls its target', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('saves', () => { expect(save(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  // The issue's stated failure mode, made a test rather than a hope: "it will
  // confidently flag a correct integration test as vacuous when the call sits
  // several frames deeper". One hop of local closure kills the common case — a
  // test that goes through a helper defined in the same file.
  it('does not flag a target reached through a local helper', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `function roundTrip(v) { return load(save(v)); }\n` +
        `it('round-trips', () => { expect(roundTrip(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  // Since #1170 a chain is credited one level only; past that the test
  // abstains -- counted, never reported and never silently passed.
  it('abstains, counted, on a chain of local helpers', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `const inner = (v) => save(v);\n` +
        `const outer = (v) => inner(v);\n` +
        `it('round-trips', () => { expect(outer(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
    expect(r.helperAbstained).toBe(1);
  });

  // Measured on canary's own suite: the largest single source of VAC-002/003
  // false positives was the testkit idiom `const { findings, write } =
  // kitFor(dir)`. `kitFor` is the imported target, `findings()` reaches it, and
  // a binding regex that only understood `const x =` saw none of that — so
  // every test in `doc-links.test.ts` read as touching nothing.
  it('tracks a target reached through a destructured binding', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `const { get, put } = save(1);\n` +
        `it('round-trips', () => { expect(get()).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  // The declare-then-assign-in-beforeEach idiom, which is what `doc-links.test.ts`
  // actually uses: `let findings: Kit['findings']` at module scope, then
  // `({ write, findings } = kitFor(root))` inside a hook. There is no declarator
  // on the line that does the binding, so a declaration-only pattern misses it
  // and every test in the file reads as touching nothing.
  it('tracks a destructuring assignment with no declarator', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `let get;\n` +
        `beforeEach(() => {\n  ({ get } = save(1));\n});\n` +
        `it('round-trips', () => { expect(get()).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('tracks a destructured binding through a chain', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `const kit = { run: () => save(1) };\n` +
        `const { run } = kit;\n` +
        `it('round-trips', () => { expect(run()).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('prefers an explicit @covers annotation over the inference', () => {
    // The graph-verified rung of the ladder: when the author states the target,
    // the rule checks THAT and reports the higher fidelity, instead of guessing
    // from the import list.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `// @covers migrate\n` +
        `it('claims to migrate', () => { expect(save(1)).toBe(1); });\n`,
    );
    const f = r.findings.filter((x) => x.rule === 'VAC-002');
    expect(f).toHaveLength(1);
    expect(f[0]!.fidelity).toBe('annotated');
    expect(f[0]!.message).toContain('migrate');
  });

  // #1666 item 1. A wrapped title puts `bodyStart` a line below the keyword,
  // and the `@covers` walk must start at the keyword's line or it stops at
  // `it.only(` as code and drops the annotation -- a false green, because the
  // wrong `@covers` then goes unchecked. The keyword search knew only bare
  // `it(`/`test(` with a `'`/`"` title.
  it.each([
    ['an .only declaration', `it.only(\n  'claims to migrate',\n`],
    ['a test.only declaration', `test.only(\n  "claims to migrate",\n`],
    ['a backtick title', `it(\n  \`claims to migrate\`,\n`],
    ['an .only backtick title', `test.only(\n  \`claims to migrate\`,\n`],
  ])('reads @covers above %s whose title wraps', (_label, opening) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `// @covers migrate\n` +
        opening +
        `  () => { expect(save(1)).toBe(1); },\n);\n`,
    );
    const f = r.findings.filter((x) => x.rule === 'VAC-002');
    expect(f).toHaveLength(1);
    expect(f[0]!.fidelity).toBe('annotated');
  });

  it('clears an annotated target that IS invoked', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `// @covers save\n` +
        `it('saves', () => { expect(save(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('skips — loudly — a file with no target signal at either tier', () => {
    // No relative imports and no annotation: the target genuinely cannot be
    // resolved. That is "cannot verify", which is a finding about the scan, not
    // a clean result for the test. It must land in `skipped`, and the tests it
    // covers must NOT count toward `checked`.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `it('adds', () => { expect(1 + 1).toBe(2); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
    expect(r.skipped?.some((s) => s.name.includes('VAC-002'))).toBe(true);
    expect(r.skipped?.[0]?.reason).toMatch(/no @covers|relative import/i);
  });
});

// #705. `canary vacuity-check` produced 65 VAC-002 findings on canary's own
// `agents/skills/test` tree, and every one of them was the inference failing to
// SEE the target rather than the test failing to invoke it: the skill suites
// bind their subject with a namespace import, load it with `await import`, or
// drive it as a subprocess. The issue rules out the cheap answers — no raised
// threshold, no muted rule, no widened blanket skip — because a suppressed
// inference and a passing check must not look alike. So each shape gets read.
describe('VAC-002 — targets the import inference could not see (#705)', () => {
  const NS_IMPORT = `import { it, expect } from 'vitest';\nimport * as store from './store.js';\n`;

  it('binds a namespace import, so a call through it counts', () => {
    // `*` is not a `\w`, so the original alternation could not match this form
    // and the file resolved to an EMPTY target set — which is why the whole
    // suite, not one test in it, drew a finding.
    const r = scan(
      'a.test.ts',
      NS_IMPORT + `it('saves', () => { expect(store.save(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('still flags a namespace-imported target that is never touched', () => {
    // The other half of the same claim: widening the inference must not turn
    // VAC-002 off for these files, only make it right about them.
    const r = scan(
      'a.test.ts',
      NS_IMPORT + `it('adds', () => { expect(1 + 1).toBe(2); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('binds a dynamically imported target', () => {
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `it('saves', async () => {\n` +
        `  const { save } = await import('./store.js');\n` +
        `  expect(save(1)).toBe(1);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('accepts a bare dynamic import as reaching the target', () => {
    // No binding at all, so no symbol exists to match. The specifier is the
    // whole evidence — a test that imports a first-party module for its side
    // effects has provably run it.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `it('loads cleanly', async () => {\n` +
        `  await import('./store.js');\n` +
        `  expect(true).toBeTruthy();\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds a handle on a first-party script driven as a subprocess', () => {
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { spawnSync } from 'node:child_process';\n` +
        `const cli = join(SCRIPTS, 'cli.mjs');\n` +
        `it('runs', () => { expect(spawnSync(cli, ['--help']).status).toBe(0); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('reads a script path written inline at the launch site', () => {
    // Nothing here binds a name to the script, so the target set stays empty
    // and only the block-level read of the literal can clear this.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { spawnSync } from 'node:child_process';\n` +
        `it('runs', () => {\n` +
        `  expect(spawnSync(process.execPath, [join(D, 'cli.mjs')]).status).toBe(0);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('does not treat spawning a bare command as reaching a target', () => {
    // The discriminator the issue names: a string argument that resolves to a
    // REPO PATH. `git` is not one, so this test still has no visible target and
    // the check must still say so rather than quietly clearing it.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import * as store from './store.js';\n` +
        `import { spawnSync } from 'node:child_process';\n` +
        `it('tags', () => { expect(spawnSync('git', ['tag']).status).toBe(0); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('keeps VAC-003 dark for an out-of-band reach, and says which rule', () => {
    // VAC-002 is answered — the subprocess ran — but VAC-003 asks "did an
    // assertion OBSERVE the target", and there is still no symbol to observe.
    // Reporting both as dark would overstate the gap; dropping the skip
    // entirely would hide a real one.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { spawnSync } from 'node:child_process';\n` +
        `it('runs', () => {\n` +
        `  expect(spawnSync(process.execPath, [join(D, 'cli.mjs')]).status).toBe(0);\n` +
        `});\n`,
    );
    const skip = r.skipped?.find((s) => s.name.includes(' VAC-003 ('));
    expect(skip).toBeDefined();
    expect(skip!.name).not.toContain('VAC-002');
    expect(skip!.reason).toMatch(/out of band/i);
  });

  it('follows a helper that declares something inside itself', () => {
    // The closure bounded each declaration's body at the NEXT declaration, so
    // any helper containing a `const` lost everything after it — here `run`
    // never saw `SCRIPT`, and every test calling `run()` read as vacuous. The
    // body now runs to the next declaration at the same brace depth.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `function run(v) {\n` +
        `  const arg = v + 1;\n` +
        `  return save(arg);\n` +
        `}\n` +
        `it('round-trips', () => { expect(run(1)).toBe(2); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });
});

// #1365. #705's subprocess and dynamic-import readers still missed the shapes a
// consumer monorepo writes, and mutation proved every flagged test live. The
// common cause: the target is reached through a same-file DECLARATION whose own
// body launches a first-party script or imports a relative module, and only the
// one-line `const x = '<script literal>'` and `const x = await import(...)`
// forms were read. A first-party helper import keeps the target set non-empty
// in most fixtures here, because an empty set makes VAC-002 abstain rather than
// fire -- the false positive needs a resolvable set that misses the real target.
// Not a `*testkit*` module: since #1751 a file whose only first-party import is
// a testkit abstains too, so it could not arm the rule.
describe('VAC-002 — subprocess helpers and await-import bindings (#1365)', () => {
  const KIT = `import { it, expect } from 'vitest';\nimport { tmpDir } from './helpers.js';\n`;

  it('reads a Prettier-wrapped execFileSync helper as a handle on its script', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `import { execFileSync } from 'node:child_process';\n` +
        `const run = (args) =>\n` +
        `  execFileSync(process.execPath, ['scripts/check-foo.mjs', ...args], {\n` +
        `    encoding: 'utf8',\n` +
        `  });\n` +
        `it('exits 1 when the workflows directory is empty', () => {\n` +
        `  expect(() => run(['--dir', 'x'])).toThrow();\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('reads a spawnSync helper written as a function declaration', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `import { spawnSync } from 'node:child_process';\n` +
        `function run(args) {\n` +
        `  return spawnSync(process.execPath, ['scripts/check-foo.mjs', ...args]);\n` +
        `}\n` +
        `it('exits 0', () => { expect(run([]).status).toBe(0); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('reads a fork helper', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `import { fork } from 'node:child_process';\n` +
        `const start = () => fork('scripts/worker.mjs', ['--once']);\n` +
        `it('forks', () => { expect(start().connected).toBe(true); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('checks a subprocess-only file instead of abstaining on it', () => {
    // No first-party import at all: the helper IS the target, so the file
    // is no longer "target unresolvable" and VAC-002 actually runs.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { execFileSync } from 'node:child_process';\n` +
        `function run(args) {\n` +
        `  return execFileSync(process.execPath, ['scripts/check-foo.mjs', ...args]);\n` +
        `}\n` +
        `it('runs', () => { expect(run([])).toBe(''); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
    expect(r.skipped ?? []).toEqual([]);
  });

  it('still flags a test that never calls the subprocess helper', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `import { spawnSync } from 'node:child_process';\n` +
        `function run(args) {\n` +
        `  return spawnSync(process.execPath, ['scripts/check-foo.mjs', ...args]);\n` +
        `}\n` +
        `it('adds', () => { expect(1 + 1).toBe(2); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('does not treat a helper that spawns a bare command as a handle', () => {
    // The #705 discriminator holds: `git` is not a repo path.
    const r = scan(
      'a.test.ts',
      KIT +
        `import { spawnSync } from 'node:child_process';\n` +
        `function tag() {\n` +
        `  return spawnSync('git', ['tag']);\n` +
        `}\n` +
        `it('tags', () => { expect(tag().status).toBe(0); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('does not read a file-name literal outside the launch as a script', () => {
    // From canary's own tree: `git ls-files` piped into a `.d.ts` filter. The
    // launch and the literal sit in one helper but the literal is not an
    // ARGUMENT of the launch, so the file has no target and stays abstained.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { execFileSync } from 'node:child_process';\n` +
        `function sources() {\n` +
        `  return execFileSync('git', ['ls-files', root], { encoding: 'utf8' })\n` +
        `    .split('\\n')\n` +
        `    .filter((f) => !f.endsWith('.d.ts'));\n` +
        `}\n` +
        `it('reads config', () => { expect(cfg().strict).toBe(true); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('does not read an import written inside a fixture string as a handle', () => {
    // Review of #1667: the declaration's evidence was read over its whole raw
    // body, string content included, so a source fixture made `FIX` a target
    // and silenced the real VAC-002 below it.
    const r = scan(
      'a.test.ts',
      KIT +
        `const FIX = "const m = await import('./m.js')";\n` +
        `it('b', () => { expect(FIX.length).toBe(3); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('does not read a glob passed to a bare command as a script', () => {
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `import { execFileSync } from 'node:child_process';\n` +
        `function tracked() {\n` +
        `  return execFileSync('git', ['ls-files', '--', 'ts/test/*.ts']);\n` +
        `}\n` +
        `it('reads config', () => { expect(cfg().strict).toBe(true); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds `(await import(x)).default`', () => {
    const r = scan(
      'a.test.tsx',
      `import { it, expect } from 'vitest';\n` +
        `const Route = (await import('../health-tracker')).default;\n` +
        `const { formatSyncTime } = await import('../health-tracker');\n` +
        `it('heads the section', () => {\n` +
        `  render(<Route />);\n` +
        `  expect(screen.getByText('THIS PHONE')).toBeTruthy();\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds `(await import(x)).named`', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `const save = (await import('./store.js')).save;\n` +
        `it('saves', () => { expect(save(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds a destructured dynamic import assigned in a hook', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `let save;\n` +
        `beforeAll(async () => {\n` +
        `  ({ save } = await import('./store.js'));\n` +
        `});\n` +
        `it('saves', () => { expect(save(1)).toBe(1); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds names loaded through a same-file import wrapper', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `const importRoute = () => import('../route.js');\n` +
        `it('posts', async () => {\n` +
        `  const { POST } = await importRoute();\n` +
        `  expect((await POST(req)).status).toBe(200);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('binds a wrapper-loaded name destructured at module scope', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `const importRoute = () => import('../route.js');\n` +
        `const { POST } = await importRoute();\n` +
        `it('posts', async () => { expect((await POST(req)).status).toBe(200); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
  });

  it('still flags a test that ignores the dynamically imported target', () => {
    const r = scan(
      'a.test.ts',
      KIT +
        `const Route = (await import('../health-tracker')).default;\n` +
        `it('adds', () => { expect(1 + 1).toBe(2); });\n`,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });
});

// #1672. A module-scope `let` that a hook reassigns is the subject's handle in
// a common suite shape -- `let mod; beforeAll(async () => { mod = await
// import('../x') })`. No declaration pattern bounds the assignment, so with
// another relative import in the file the test calling `mod.save()` drew a
// false VAC-002 (`mod.save(` is not a call of `mod`, so it did not even
// abstain). An assignment that REACHES the target binds the name; one that
// does not leaves it unresolved, so #1170's abstention still holds.
describe('VAC-002 — a module-scope let a hook reassigns (#1672)', () => {
  const HEAD3 =
    `import { it, expect, beforeAll, beforeEach } from 'vitest';\n` +
    `import { tmpDir, makeStore } from './helpers.js';\n` +
    `let mod;\n`;
  const TEST3 = `it('saves', () => { expect(mod.save(1)).toBe(1); });\n`;

  it.each([
    [
      'a dynamic import in beforeAll',
      `beforeAll(async () => {\n  mod = await import('../store.js');\n});\n`,
    ],
    [
      'a .default dynamic import in beforeEach',
      `beforeEach(async () => {\n  mod = (await import('./store.js')).default;\n});\n`,
    ],
    [
      'a require in beforeEach',
      `beforeEach(() => {\n  mod = require('../store.js');\n});\n`,
    ],
    [
      'a plain assignment of an imported binding',
      `beforeEach(() => {\n  mod = makeStore;\n});\n`,
    ],
    [
      'a call of an imported binding',
      `beforeEach(() => {\n  mod = makeStore(tmpDir());\n});\n`,
    ],
  ])('reads %s as the target', (_label, hook) => {
    const r = scan('a.test.ts', HEAD3 + hook + TEST3);
    expect(rules(r.findings)).not.toContain('VAC-002');
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  it('resolves a file whose only first-party reach is the hook import', () => {
    const r = scan(
      'a.test.ts',
      `import { it, expect, beforeAll } from 'vitest';\n` +
        `let mod;\n` +
        `beforeAll(async () => {\n  mod = await import('../store.js');\n});\n` +
        TEST3,
    );
    expect(rules(r.findings)).not.toContain('VAC-002');
    expect(r.skipped ?? []).toEqual([]);
  });

  it('still reports a test whose hook-assigned name reaches nothing', () => {
    const r = scan(
      'a.test.ts',
      HEAD3 + `beforeEach(() => {\n  mod = { save: (n) => n };\n});\n` + TEST3,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });

  it('ignores an assignment to a property or a comparison', () => {
    const r = scan(
      'a.test.ts',
      HEAD3 +
        `beforeEach(() => {\n  cfg.mod = makeStore();\n  if (mod == makeStore) {}\n});\n` +
        TEST3,
    );
    expect(rules(r.findings)).toContain('VAC-002');
  });
});

// #1681. VAC-002 read the RAW test body, comments included -- and a body runs
// to the next declaration, so it also owned the comment above the NEXT test.
// Once #1672 bound common words (`template`, `root`, `store`) as target names,
// prose saying "not the template's" counted as invoking the target, and a test
// whose only line was `expect(hookSpawns).toBe(0)` passed in silence. The
// verdict now reads the comment-stripped body, the same lines every other rule
// reads.
describe('VAC-002 — a comment is not an invocation (#1681)', () => {
  const HEAD4 =
    `import { it, expect, beforeEach } from 'vitest';\n` +
    `import { makeStore } from './helpers.js';\n` +
    `let template;\n` +
    `let hookSpawns = 0;\n` +
    `beforeEach(() => {\n  template = makeStore();\n});\n`;
  const vac002Tests = (r: ReturnType<typeof scan>) =>
    r.findings.filter((f) => f.rule === 'VAC-002').map((f) => f.test);

  it.each([
    [
      'a one-level name',
      `it('counts', () => {\n  // the template's copy\n  expect(hookSpawns).toBe(0);\n});\n`,
    ],
    [
      'a direct import',
      `it('counts', () => {\n  // makeStore is not called here\n  expect(hookSpawns).toBe(0);\n});\n`,
    ],
  ])('reports a test whose only mention of %s is a comment', (_l, test) => {
    const r = scan('a.test.ts', HEAD4 + test);
    expect(vac002Tests(r)).toEqual(['counts']);
  });

  it('does not credit a test with the comment above the next one', () => {
    const r = scan(
      'a.test.ts',
      HEAD4 +
        `it('counts', () => {\n  expect(hookSpawns).toBe(0);\n});\n\n` +
        `// a push lands here, not the template's\n` +
        `it('pushes', () => {\n  expect(template.push()).toBe(1);\n});\n`,
    );
    expect(vac002Tests(r)).toEqual(['counts']);
  });

  // Pinned, NOT changed by #1681: a value binding (not a function) counts as
  // invoked on a bare mention in code, e.g. `join(root, 'wt')`.
  it('still counts a bare code mention of a hook-assigned value', () => {
    const r = scan(
      'a.test.ts',
      HEAD4 + `it('uses', () => {\n  expect(use(template)).toBe(1);\n});\n`,
    );
    expect(vac002Tests(r)).toEqual([]);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  // The `deeper` -> `invoked` transition #1679 introduced: a test that reaches
  // the target only through a two-level helper chain abstains, but naming a
  // hook-assigned value in code lifts it to `invoked`.
  it('lifts a two-level helper chain to invoked via a hook-assigned value', () => {
    const chain =
      `const raw = () => makeStore();\n` + `const helper = () => raw();\n`;
    const deeper = scan(
      'a.test.ts',
      HEAD4 + chain + `it('t', () => {\n  expect(helper()).toBe(1);\n});\n`,
    );
    expect(vac002Tests(deeper)).toEqual([]);
    expect(deeper.helperAbstained).toBe(1);
    const lifted = scan(
      'a.test.ts',
      HEAD4 +
        chain +
        `it('t', () => {\n  expect(helper(template)).toBe(1);\n});\n`,
    );
    expect(vac002Tests(lifted)).toEqual([]);
    expect(lifted.helperAbstained ?? 0).toBe(0);
  });

  it('does not lift a two-level chain on a comment mention', () => {
    const r = scan(
      'a.test.ts',
      HEAD4 +
        `const raw = () => makeStore();\n` +
        `const helper = () => raw();\n` +
        `it('t', () => {\n  // see template\n  expect(helper()).toBe(1);\n});\n`,
    );
    expect(r.helperAbstained).toBe(1);
  });
});

// #1691. #1681 only stripped lines that START with `//`, `#` or `*`, and the
// annotation walk had its own `/*` check, so the two disagreed and a comment
// AFTER code, or a `/* ... */` line, still counted as naming the target.
describe('VAC-002 — a trailing or block comment is not an invocation (#1691)', () => {
  const HEAD =
    `import { it, expect } from 'vitest';\n` +
    `import { makeStore } from './helpers.js';\n` +
    `let hookSpawns = 0;\n`;
  const vac002Tests = (r: ReturnType<typeof scan>) =>
    r.findings.filter((f) => f.rule === 'VAC-002').map((f) => f.test);

  it.each([
    ['a trailing // comment', `  expect(hookSpawns).toBe(0); // makeStore\n`],
    [
      'a /* */ line',
      `  /* makeStore() is not called */\n  expect(hookSpawns).toBe(0);\n`,
    ],
    [
      'a trailing /* */ span',
      `  expect(hookSpawns /* makeStore */).toBe(0);\n`,
    ],
  ])('reports a test whose only mention is %s', (_l, body) => {
    const r = scan('a.test.ts', HEAD + `it('counts', () => {\n${body}});\n`);
    expect(vac002Tests(r)).toEqual(['counts']);
  });

  // The negative: `//` inside a string is content, not a comment, so a call
  // written after one on the same line still counts.
  it('still counts a call that follows a // inside a string', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `it('fetches', () => {\n  expect(get('http://x', makeStore())).toBe(1);\n});\n`,
    );
    expect(vac002Tests(r)).toEqual([]);
  });

  it('still counts a call that follows a closed /* */ span', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `it('calls', () => {\n  /* setup */ expect(makeStore()).toBe(1);\n});\n`,
    );
    expect(vac002Tests(r)).toEqual([]);
  });

  // Python has its own comment syntax: `//` is floor division and `/*` is not
  // a token, so only a quote-aware `#` opens a comment. Reading the JS forms in
  // a Python body blanked `10 // target(5)` down to `10` -- a false VAC-002.
  describe('in a Python body', () => {
    const PY_HEAD = `from store import target\n\n`;
    const pyTest = (body: string) =>
      vac002Tests(scan('test_a.py', PY_HEAD + `def test_t():\n${body}`));

    it('keeps a call that follows `//` floor division', () => {
      expect(pyTest(`    assert 10 // target(5) == 2\n`)).toEqual([]);
    });

    it('still counts a call that a trailing `#` comment follows', () => {
      expect(pyTest(`    assert target(1) == 2  # the happy path\n`)).toEqual(
        [],
      );
    });

    it('reports a test whose only mention is a trailing `#` comment', () => {
      expect(
        pyTest(`    value = 1\n    assert value == 1  # target(1)\n`),
      ).toEqual(['test_t']);
    });

    it('does not read a `#` inside a string as a comment', () => {
      expect(pyTest(`    assert f('#', target(1)) == 1\n`)).toEqual([]);
    });
  });
});

// Follow-up to #1697. The JS comment tokenizer had no regex-literal arm, and
// blanking leaves a regex's content intact, so an unescaped `//` or `/*` in a
// character class opened a "comment" that swallowed the rest of the line --
// and the call after it -- for a false VAC-002.
describe('VAC-002 — a // or /* inside a regex literal is not a comment', () => {
  const HEAD =
    `import { it, expect } from 'vitest';\n` +
    `import { makeStore } from './helpers.js';\n` +
    `let hookSpawns = 0;\n`;
  const vac002Tests = (body: string) =>
    scan('a.test.ts', HEAD + `it('counts', () => {\n${body}});\n`)
      .findings.filter((f) => f.rule === 'VAC-002')
      .map((f) => f.test);

  it.each([
    ['a // in a character class', `/[//]/g`],
    ['a /* in a character class', `/[/*]/g`],
  ])('still counts a call that follows %s', (_l, regex) => {
    expect(
      vac002Tests(
        `  expect('a/b'.replace(${regex}, '') + makeStore()).toBe(1);\n`,
      ),
    ).toEqual([]);
  });

  // The guards: skipping regex literals must not turn a real comment into code.
  it('still reads a // after division as a comment', () => {
    expect(
      vac002Tests(`  expect(hookSpawns / 2 // makeStore()\n  ).toBe(0);\n`),
    ).toEqual(['counts']);
  });

  it('still reads a trailing // after a regex literal as a comment', () => {
    expect(
      vac002Tests(`  expect(/[//]/.test('x')).toBe(false); // makeStore(1)\n`),
    ).toEqual(['counts']);
  });
});

// #1704. The comment model was per line: any JS line STARTING with `#` or `*`
// was all comment (a proxy for "inside a block"), and a `/*` that did not close
// on its own line covered only that line. So a private field or a `*`
// continuation was dropped as prose, a block's middle line read as code, and a
// Python f-string's `{...}` field was blanked with its string.
describe('VAC-002 — the comment model reads three code shapes correctly (#1704)', () => {
  const HEAD =
    `import { it, expect } from 'vitest';\n` +
    `import { makeStore } from './helpers.js';\n` +
    `let hookSpawns = 0;\n`;
  const vac002Tests = (body: string) =>
    scan('a.test.ts', HEAD + `it('counts', () => {\n${body}});\n`)
      .findings.filter((f) => f.rule === 'VAC-002')
      .map((f) => f.test);

  it.each([
    [
      'a private field initialiser',
      `  class K {\n    #count = makeStore();\n  }\n  expect(new K()).toBeTruthy();\n`,
    ],
    [
      'a leading-* expression continuation',
      `  const v = 2\n    * makeStore();\n  expect(v).toBe(2);\n`,
    ],
  ])('counts a call on %s as an invocation', (_l, body) => {
    expect(vac002Tests(body)).toEqual([]);
  });

  it('reads the middle line of a multi-line /* */ as comment', () => {
    expect(
      vac002Tests(
        `  /*\n     makeStore()\n  */\n  expect(hookSpawns).toBe(0);\n`,
      ),
    ).toEqual(['counts']);
  });

  it('reads a /** */ block line that opens with * as comment', () => {
    expect(
      vac002Tests(
        `  /**\n   * makeStore() is not called here\n   */\n  expect(hookSpawns).toBe(0);\n`,
      ),
    ).toEqual(['counts']);
  });

  it.each([
    ['a /*/ that does not close', `  /*/\n     makeStore()\n  */\n`],
    [
      'a block reopened after code',
      `  /* a */ x(); /* b\n     makeStore()\n  */\n`,
    ],
  ])('reads the next line of %s as comment', (_l, body) => {
    expect(vac002Tests(body + `  expect(hookSpawns).toBe(0);\n`)).toEqual([
      'counts',
    ]);
  });

  it('counts a call between two closed blocks on one line', () => {
    expect(
      vac002Tests(`  /* a */ expect(makeStore()).toBe(1); /* b */\n`),
    ).toEqual([]);
  });

  it('counts a call that follows the close of a multi-line block', () => {
    expect(
      vac002Tests(`  /*\n     setup\n  */ expect(makeStore()).toBe(1);\n`),
    ).toEqual([]);
  });

  describe('in a Python body', () => {
    const pyTest = (body: string) =>
      scan('test_a.py', `from store import target\n\ndef test_t():\n${body}`)
        .findings.filter((f) => f.rule === 'VAC-002')
        .map((f) => f.test);

    it.each([
      ['an f-string', `    assert f"{target(1)}" == '1'\n`],
      ['an rf-string', `    assert rf'{target(1)}' == '1'\n`],
      ['a triple-quoted F-string', `    assert F"""x{target(1)}""" == 'x1'\n`],
    ])('counts a call inside %s replacement field', (_l, body) => {
      expect(pyTest(body)).toEqual([]);
    });

    it('does not count a {{ }} escape as a replacement field', () => {
      expect(pyTest(`    assert f"{{target(1)}}" == '1'\n`)).toEqual([
        'test_t',
      ]);
    });

    it('still blanks a plain string that names the target', () => {
      expect(pyTest(`    assert "{target(1)}" == '1'\n`)).toEqual(['test_t']);
    });
  });

  // A `/` that opens a line was always read as a regex, so the regex could
  // swallow a trailing comment and its call. The line above decides now.
  describe('a line that starts with /', () => {
    it('reads a division continuation as division', () => {
      expect(
        vac002Tests(
          `  const a = 4\n  / 2 // makeStore()\n  expect(a).toBe(2);\n`,
        ),
      ).toEqual(['counts']);
    });

    it('reads a JSX self-closing line as code', () => {
      expect(
        vac002Tests(
          `  const el = (<div\n  />); // makeStore()\n  expect(el).toBeTruthy();\n`,
        ),
      ).toEqual(['counts']);
    });

    it('still reads a regex after a block comment as a regex', () => {
      expect(
        vac002Tests(
          `  expect(/* c */ /[//]/.test('x')).toBe(false); // makeStore()\n`,
        ),
      ).toEqual(['counts']);
    });

    it('still reads a regex that opens a line after an operator', () => {
      expect(
        vac002Tests(
          `  const ok =\n  /[//]/.test('x'); // makeStore()\n  expect(ok).toBe(true);\n`,
        ),
      ).toEqual(['counts']);
    });
  });
});

describe('VAC-003 — every assertion asserts absence', () => {
  // The canary-katana case from #486: `expect(existsSync(ledger)).toBe(false)`
  // was free, because the buggy code exited before the write. An all-absence
  // test passes identically when the code under test never ran at all.
  it('flags a test whose only assertion is an absence', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('does not write the ledger', () => {\n` +
        `  save(['--help']);\n` +
        `  expect(existsSync(ledger)).toBe(false);\n` +
        `});\n`,
    );
    const f = r.findings.filter((x) => x.rule === 'VAC-003');
    expect(f).toHaveLength(1);
    expect(f[0]!.suggestion).toMatch(/actually ran|exit code|positive/i);
  });

  it.each([
    'expect(res.err).toBeNull();',
    'expect(res.err).toBeUndefined();',
    'expect(res.warnings).toHaveLength(0);',
    'expect(res.warnings).toEqual([]);',
    'expect(res.ok).toBeFalsy();',
    'expect(res.err).not.toBeDefined();',
  ])('recognises %s as an absence assertion', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('is quiet', () => {\n  save(1);\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-003');
  });

  // Measured, and it moved the rule: the first cut reported 254 findings over
  // canary's own 2154 tests, and the overwhelming majority were plain negative
  // tests of the form `expect(isCI()).toBe(false)`. Those are not vacuous at
  // all — the assertion observes the TARGET'S OWN RETURN VALUE, so the target
  // provably ran and the `false` is load-bearing.
  //
  // The katana defect from #486 is the other shape: the absence is observed
  // somewhere ELSE (the filesystem), so nothing in the test proves the operation
  // ran, and the buggy code satisfied it by exiting early. That distinction —
  // does the absence assertion invoke the target, or watch a bystander — is what
  // VAC-003 actually keys on.
  it('does not flag a negative assertion on the target’s own return value', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('is false for an empty env', () => {\n  expect(save('')).toBe(false);\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-003');
  });

  it('skips VAC-003 too when no target can be resolved', () => {
    // Without a target set the rule cannot ask its central question, so the
    // honest outcome is a recorded skip — not a quiet pass, and not a guess.
    const r = scan(
      'a.test.ts',
      `import { it, expect } from 'vitest';\n` +
        `it('is quiet', () => { expect(readFileSync('x')).toBeNull(); });\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-003');
    expect(r.skipped?.some((s) => s.name.includes('VAC-003'))).toBe(true);
  });

  it('clears a test that also asserts a positive precondition', () => {
    // One assertion proving the operation RAN is the whole fix: with it, the
    // absence assertion is load-bearing rather than free.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('does not write the ledger', () => {\n` +
        `  const res = save(['--help']);\n` +
        `  expect(res.exitCode).toBe(0);\n` +
        `  expect(existsSync(ledger)).toBe(false);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-003');
  });

  it('flags a bystander declared inside the test body (#871)', () => {
    // `closeOverLocals` bounded a declaration at its next sibling. Inside a
    // test body there is usually no later sibling, so `subs` absorbed the rest
    // of the test — including `save(subs)` — and read as reaching the target,
    // which silenced VAC-003 on exactly the all-absence-on-a-bystander shape.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n` +
        `  const subs = [1];\n` +
        `  save(subs);\n` +
        `  expect(subs).toBeNull();\n` +
        `});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-003');
  });

  it('still clears a local whose own initializer calls the target (#871)', () => {
    // The fix must not blind the helper case: `res` is built BY the target.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n` +
        `  const res = save([1]);\n` +
        `  expect(res).not.toBeNull();\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-003');
  });

  it('flags the pytest form', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_is_quiet():\n    save(1)\n    assert result.err is None\n`,
    );
    expect(rules(r.findings)).toContain('VAC-003');
  });

  it('does not flag an assertion-free test — that is LINT-006 territory', () => {
    // Overlap is the enemy: a test with zero assertions is already reported by
    // the static linter, and reporting it twice makes an author dismiss both.
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('does nothing', () => {\n  save(1);\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-003');
  });
});

describe('VAC-005 — trivially true presence on a bystander (#870)', () => {
  // VAC-003's mirror image. The planted defect from #870: the subject was built
  // by the test BEFORE the target ran, so `toBeDefined()` was true before the
  // call and stays true for any implementation, a deleted one included.
  it('flags the planted #870 shape', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('handles an empty victim list', () => {\n` +
        `  const subs = [{ id: 's1', name: 'x' }];\n` +
        `  save([], subs);\n` +
        `  expect(subs).toBeDefined();\n` +
        `});\n`,
    );
    const f = r.findings.filter((x) => x.rule === 'VAC-005');
    expect(f).toHaveLength(1);
    expect(f[0]!.line).toBe(6);
    expect(f[0]!.severity).toBe('warning');
    expect(f[0]!.suggestion).toMatch(/returns or changes/);
  });

  it.each([
    'expect(subs).toBeDefined();',
    'expect(subs).toBeTruthy();',
    'expect(subs.length).toBeTruthy();',
  ])('recognises %s as trivially true on a bystander', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n  const subs = [1];\n  save(subs);\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-005');
  });

  // Clause 2 is the rule, not a refinement (the VAC-003 lesson: 254 findings
  // before "observes the target" was added).
  it.each([
    [
      'the target’s return value',
      `const r = save(1);\n  expect(r).toBeDefined();`,
    ],
    ['the target inline', `expect(save(1)).toBeDefined();`],
    [
      'a later reassignment from the target',
      `let r = null;\n  r = save(1);\n  expect(r).toBeTruthy();`,
    ],
    [
      'an awaited target',
      `const r = await save(1);\n  expect(r).toBeDefined();`,
    ],
  ])('does not flag presence on %s', (_label, body) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('x', async () => {\n  ${body}\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-005');
  });

  it('does not flag a test with one non-trivial assertion', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n  const subs = [1];\n  save(subs);\n` +
        `  expect(subs).toBeDefined();\n  expect(subs).toEqual([1, 2]);\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-005');
  });

  it('does not flag a subject it cannot prove is a bystander', () => {
    // Declared outside the body (a hook, module scope): the target may have
    // assigned it. Unprovable means no finding, never a guess.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n  save(1);\n  expect(shared).toBeDefined();\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-005');
  });

  it('leaves an all-absence test to VAC-003 rather than reporting it twice', () => {
    // Two rules on one test make an author dismiss both. A negated absence
    // (`.not.toBeNull()`) is presence since #1364, so it is VAC-005's to judge.
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('x', () => {\n  const subs = [1];\n  save(subs);\n  expect(subs).toBeNull();\n});\n`,
    );
    expect(rules(r.findings)).toEqual(['VAC-003']);
    expect(rules(r.findings)).not.toContain('VAC-005');
  });

  it.each([['assert subs is not None'], ['assert subs']])(
    'flags the pytest form `%s`',
    (line) => {
      const r = scan(
        'test_a.py',
        `from store import save\n\ndef test_x():\n    subs = [1]\n    save(subs)\n    ${line}\n`,
      );
      expect(rules(r.findings)).toContain('VAC-005');
    },
  );

  it('does not flag pytest presence on the target’s return value', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_x():\n    r = save(1)\n    assert r is not None\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-005');
  });
});

describe('severity reflects confidence, not appetite', () => {
  it('rates the deterministic rule critical and the inferred ones warning', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('a', () => { save(1); expect(true).toBe(true); });\n` +
        `it('b', () => { const row = {}; expect(row).toEqual({}); });\n`,
    );
    const sev = new Map(r.findings.map((f) => [f.rule, f.severity]));
    expect(sev.get('VAC-001')).toBe('critical');
    expect(sev.get('VAC-002')).toBe('warning');
  });
});

// #1171 — VAC-001 compared the two sides AFTER string content was blanked, so
// every string argument collapsed to the same run of spaces and whitespace
// normalisation then erased its length. `score(9, 0, "severe")` and
// `score(9, 0, "unknown")` both read as `score(9,0,"")`: same callee, different
// arguments, reported as a `critical` self-comparison. The full call expression
// -- callee plus normalised argument list, string contents included -- is what
// decides it now.
describe('VAC-001 — same callee, different arguments (#1171)', () => {
  it('does not flag either repro from the issue', () => {
    const r = scan(
      'a.test.ts',
      `import { expect, it } from "vitest";\n` +
        `import { score } from "./score.js";\n\n` +
        `it("orders the header before the body", () => {\n` +
        `  const out = render();\n` +
        `  expect(out.indexOf("header")).toBeLessThan(out.indexOf("body"));\n` +
        `});\n\n` +
        `it("ranks a severe gap above an unknown one", () => {\n` +
        `  expect(score(9, 0, "severe")).toBeGreaterThan(score(9, 0, "unknown"));\n` +
        `});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it.each([
    `expect(save('a')).toBe(save('b'));`,
    `expect(save('a b')).toBe(save('ab'));`,
    'expect(save(`x`)).toBe(save(`y`));',
    `expect(save("it's")).toBe(save("its"));`,
  ])('does not flag %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('checks', () => {\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  // The genuine self-comparisons stay critical: the literal tautology and the
  // same binding. Identical CALLS are two evaluations and stopped being one in
  // #1233 -- see that describe block.
  it.each([`expect(true).toBe(true);`, `expect(out).toBe(out);`])(
    'still flags %s',
    (line) => {
      const r = scan(
        'a.test.ts',
        IMPORTS + `it('proves nothing', () => {\n  ${line}\n});\n`,
      );
      expect(rules(r.findings)).toContain('VAC-001');
    },
  );

  it('does not flag the pytest form with different string arguments', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_ranks():\n    assert save("a") == save("b")\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it('still flags the pytest form on the same binding', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_same():\n    out = save("a")\n    assert out == out\n`,
    );
    expect(rules(r.findings)).toContain('VAC-001');
  });
});

// #1233. Since #1076 VAC-001 compared call expressions, so two independent
// calls with identical arguments -- a determinism or referential-identity test
// -- read as "compares a value with itself; no implementation can fail it".
// Each side is a separate evaluation, and an implementation that returns a
// fresh object or a random value per call DOES fail it. Only the same binding
// (an identifier or member path, with no call, `new` or `await`) on both sides
// is a self-comparison.
describe('VAC-001 — identical calls are two evaluations, not one value (#1233)', () => {
  it.each([
    `expect(f(1)).toBe(f(1));`,
    `expect(mod.useRouter()).toBe(mod.useRouter());`,
    `expect(deterministicUuid('client-acme:EMP-001')).toBe(deterministicUuid('client-acme:EMP-001'));`,
    `expect(load()).toBe(load());`,
    `expect(save('a', 1)).toBe(save( 'a',1 ));`,
    `expect(save(load(1))).toBe(save(load(1)));`,
    `expect(res.status()).toBe(res.status());`,
    `expect(make?.()).toBe(make?.());`,
    `expect(new Store()).toEqual(new Store());`,
    'expect(sql`select 1`).toBe(sql`select 1`);',
    `expect(make!(1)).toBe(make!(1));`,
  ])('does not flag %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('is deterministic', () => {\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it('does not flag two identical awaited values', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('is stable', async () => {\n  expect(await load()).toEqual(await load());\n});\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it.each([
    `expect(store).toBe(store);`,
    `expect(store.items.length).toBe(store.items.length);`,
    `expect('f(1)').toBe('f(1)');`,
    `expect(!(done)).toBe(!(done));`,
  ])('still flags the same binding or literal %s', (line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it('proves nothing', () => {\n  ${line}\n});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-001');
  });

  it.each([
    'assert save("a") == save("a")',
    'assert f(1) == f(1)',
    'assert obj.read() == obj.read()',
  ])('does not flag the pytest form %s', (line) => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_same():\n    ${line}\n`,
    );
    expect(rules(r.findings)).not.toContain('VAC-001');
  });

  it('still flags the pytest form on the same member path', () => {
    const r = scan(
      'test_a.py',
      `from store import save\n\ndef test_same():\n    out = save("a")\n    assert out.value == out.value\n`,
    );
    expect(rules(r.findings)).toContain('VAC-001');
  });
});

// #1170 — VAC-002 through a same-file helper. The approved contract: a call to a
// same-file helper whose body references the imported target counts as invoking
// it, exactly ONE level deep. Deeper indirection, or a helper whose body cannot
// be resolved, ABSTAINS: counted in `helperAbstained` and listed in `skipped`,
// never silently passed and never reported as VAC-002.
describe('VAC-002 — the target reached through a same-file helper (#1170)', () => {
  const HEAD =
    `import { describe, expect, it } from "vitest";\n` +
    `import { parseArgv } from "./parse-args.js";\n\n`;
  const TEST =
    `describe("parseArgv", () => {\n` +
    `  it("reads --name", () => {\n` +
    `    expect(parse("--name", "x").name).toBe("x");\n` +
    `  });\n` +
    `});\n`;

  function vac002(r: ReturnType<typeof scan>) {
    return r.findings.filter((f) => f.rule === 'VAC-002');
  }

  it.each([
    [
      'the issue repro (single-line arrow)',
      `const parse = (...argv: string[]) => parseArgv(["node", "cli", ...argv]);\n`,
    ],
    [
      'an arrow helper prettier wrapped onto the next line',
      `const parse = (...argv: string[]) =>\n  parseArgv(["node", "cli", ...argv]);\n`,
    ],
    [
      'an arrow helper with wrapped parameters',
      `const parse = (\n  ...argv: string[]\n) => {\n  return parseArgv(argv);\n};\n`,
    ],
    [
      'an async arrow helper wrapped onto the next line',
      `const parse = async (...argv: string[]) =>\n  await parseArgv(argv);\n`,
    ],
    [
      'a const-bound function expression',
      `const parse = function (...argv: string[]) {\n  return parseArgv(argv);\n};\n`,
    ],
    [
      'a function declaration',
      `function parse(...argv: string[]) {\n  return parseArgv(argv);\n}\n`,
    ],
  ])('counts %s as invoking the target', (_label, helper) => {
    const r = scan('a.test.ts', HEAD + helper + '\n' + TEST);
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  // #1179 -- a type annotation between the name and the `=` hid the helper
  // from the declaration pattern entirely, so a test calling the target through
  // it read as never invoking anything.
  it.each([
    [
      'the issue repro (a named function type)',
      `type Parser = (...a: string[]) => { name: string };\n` +
        `const parse: Parser = (...a) => parseArgv(a);\n`,
    ],
    [
      'an inline function type, whose own `=>` precedes the `=`',
      `const parse: (...a: string[]) => { name: string } = (...a) =>\n  parseArgv(a);\n`,
    ],
    [
      'a generic type annotation',
      `const parse: Fn<string[], { name: string }> = (...a) => parseArgv(a);\n`,
    ],
    [
      'a typed `let` bound to a function expression',
      `let parse: Parser = function (...a: string[]) {\n  return parseArgv(a);\n};\n`,
    ],
    [
      'an exported typed const',
      `export const parse: Parser = (...a) => parseArgv(a);\n`,
    ],
  ])(
    'counts a typed helper declaration (%s) as invoking the target',
    (_label, helper) => {
      const r = scan('a.test.ts', HEAD + helper + '\n' + TEST);
      expect(vac002(r)).toEqual([]);
      expect(r.helperAbstained ?? 0).toBe(0);
    },
  );

  it('still reports a test whose typed helper never references the target', () => {
    const r = scan(
      'a.test.ts',
      HEAD + `const parse: Parser = (...a) => ({ name: a[1] });\n\n` + TEST,
    );
    expect(vac002(r)).toHaveLength(1);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  it('abstains, counted, when a typed helper reaches the target two helpers deep', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `const raw: Raw = (argv) => parseArgv(argv);\n` +
        `const parse: Parser = (...argv) => raw(["node", ...argv]);\n\n` +
        TEST,
    );
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained).toBe(1);
  });

  // The real positive must keep firing: a same-file helper that does NOT reach
  // the target, and a test that never calls the target itself.
  it('still reports a test whose helper never references the target', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `const parse = (...argv: string[]) =>\n  ({ name: argv[1] });\n\n` +
        TEST,
    );
    expect(vac002(r)).toHaveLength(1);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  // A function declaration used to own the text up to its next sibling
  // declaration, so a non-reaching helper swallowed the test below it that DID
  // call the target -- and a second test calling only that helper went quiet.
  it('still reports a test whose function-declaration helper never references the target', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `function parse(...argv: string[]) {\n  return { name: argv[1] };\n}\n\n` +
        `it("direct", () => {\n  expect(parseArgv(["--name", "x"]).name).toBe("x");\n});\n\n` +
        `it("through the helper", () => {\n  expect(parse("--name", "x").name).toBe("x");\n});\n`,
    );
    expect(vac002(r).map((f) => f.test)).toEqual(['through the helper']);
  });

  it('continues an initializer onto a line that starts with `.`', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `const parse = (...argv: string[]) => base\n` +
        `  .with(parseArgv(argv));\n\n` +
        TEST,
    );
    expect(vac002(r)).toEqual([]);
  });

  // The two degenerate function shapes: an unterminated body runs to the end
  // of the file, and a bodyless signature owns nothing that names the target.
  it('runs an unterminated function body to the end of the file', () => {
    const r = scan(
      'a.test.ts',
      HEAD + TEST + `function parse(...argv: string[]) {\n  parseArgv(argv);\n`,
    );
    expect(vac002(r)).toEqual([]);
  });

  it('gives a bodyless function signature nothing that reaches the target', () => {
    const r = scan(
      'a.test.ts',
      HEAD + TEST + `function parse(...argv: string[]): Args;\n`,
    );
    expect(vac002(r)).toHaveLength(1);
  });

  // Measured on canary's own `perf-ratchet.test.ts`: a helper with an object
  // RETURN TYPE had that type's `{` taken for its body, so `run` was cut off
  // before it named the target and 56 correct tests read as vacuous.
  it('reads past an object return type to the real function body', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `function parse(extra: string[] = []): { name: string } {\n` +
        `  return parseArgv(extra);\n}\n\n` +
        TEST,
    );
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  it('abstains, counted, when the target is two helpers deep', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `const raw = (argv: string[]) => parseArgv(argv);\n` +
        `const parse = (...argv: string[]) => raw(["node", ...argv]);\n\n` +
        TEST,
    );
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained).toBe(1);
    const skip = r.skipped?.find((s) => s.name.includes('VAC-002'));
    expect(skip?.reason).toMatch(/more than one/i);
  });

  it('abstains, counted, when the helper body cannot be resolved', () => {
    // Declared at module scope with no initializer, assigned inside a hook by
    // a plain assignment the declaration patterns cannot bound.
    const r = scan(
      'a.test.ts',
      HEAD +
        `let parse: (...argv: string[]) => { name: string };\n` +
        `beforeEach(() => {\n  parse = makeParser();\n});\n\n` +
        TEST,
    );
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained).toBe(1);
    const skip = r.skipped?.find((s) => s.name.includes('VAC-002'));
    expect(skip?.reason).toMatch(/could not be resolved/i);
  });

  it('does not abstain on a test that calls the target directly', () => {
    const r = scan(
      'a.test.ts',
      HEAD +
        `const raw = (argv: string[]) => parseArgv(argv);\n` +
        `const parse = (...argv: string[]) => raw(["node", ...argv]);\n\n` +
        `it("direct", () => {\n  expect(parseArgv(["--name", "x"]).name).toBe("x");\n});\n`,
    );
    expect(vac002(r)).toEqual([]);
    expect(r.helperAbstained ?? 0).toBe(0);
  });

  // #871 must survive the wrapped-initializer fix: a one-line bystander
  // declaration inside a test still ends at its own line, so it cannot absorb
  // the target call below it.
  it('still ends a one-line bystander declaration at its own line', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('writes nothing', () => {\n` +
        `  const ledger = '/tmp/x';\n` +
        `  save(1);\n` +
        `  expect(exists(ledger)).toBe(false);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-003');
  });

  // The typed form must keep #871's boundary too: now that a typed declaration
  // IS a declaration, it owns only its own statement.
  it('still ends a one-line typed bystander declaration at its own line', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('writes nothing', () => {\n` +
        `  const ledger: string = '/tmp/x';\n` +
        `  save(1);\n` +
        `  expect(exists(ledger)).toBe(false);\n` +
        `});\n`,
    );
    expect(rules(r.findings)).toContain('VAC-003');
  });
});

describe('component tests in .tsx/.jsx (#1180)', () => {
  const RTL = `import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Button } from './Button';

it('shows the label', () => {
  render(<Button label="Don't stop"><p>It's {count} items</p></Button>);
  expect(screen.getByText("It's 3 items")).toBeInTheDocument();
});
`;

  it('reads a .tsx component test instead of excluding it', () => {
    const result = scan('Button.test.tsx', RTL);
    expect(result.checked).toBe(1);
    expect(rules(result.findings)).toEqual([]);
  });

  it('reads .jsx too', () => {
    expect(scan('Button.test.jsx', RTL).checked).toBe(1);
  });

  it('still catches a vacuous component test', () => {
    const vacuous = `import { it, expect } from 'vitest';
import { Button } from './Button';

it('renders', () => {
  render(<Button><p>It's here</p></Button>);
  expect(true).toBe(true);
});
`;
    expect(rules(scan('Button.test.tsx', vacuous).findings)).toContain(
      'VAC-001',
    );
  });

  it('counts every test in a file with a generic helper (review repro)', () => {
    const code = `import { it, expect } from 'vitest';
import { Banner } from './Banner';
const renderWith = <P extends object>(ui: unknown, _p?: P) => render(ui);
it('shows the warning', () => {
  renderWith(<Banner>Don't panic</Banner>);
  expect(screen.getByRole('alert')).toBeVisible();
});
it('has a label', () => {
  renderWith(<Banner>ok</Banner>);
  expect(screen.getByText('ok')).toBeVisible();
});
`;
    expect(scan('Banner.test.tsx', code).checked).toBe(2);
  });

  it('counts every test when an assertion uses a regex with a quote', () => {
    const code = `import { it, expect } from 'vitest';
import { List } from './List';
it('a', () => { render(<List />); expect(screen.getByText(/you don't have any/i)).toBeVisible(); });
it('b', () => { render(<List />); expect(screen.getByText('x')).toBeVisible(); });
it('c', () => { render(<List />); expect(screen.getByText('y')).toBeVisible(); });
`;
    expect(scan('List.test.tsx', code).checked).toBe(3);
  });
});

// bug-fleet A6 repro (base b0e258bd). The `@covers` look-back walks up from a
// declaration one line at a time; on a file whose first line is blank it never
// advanced past line 1 and the scan spun forever. A sync loop cannot be timed
// out in-process, so a budget on the walk's own primitive turns the hang into
// a red assertion instead of a stuck worker.
// #1669, option (a). A `.skip` test never runs, so it cannot pass vacuously --
// LINT-006 already exempts it. Since #1665 the enumerator reads `.skip`, so VAC
// began scanning bodies it never saw and reported them as findings. Exempting
// them must not read as "checked clean" either: a skipped test leaves the
// denominator and is disclosed as a skip with its reason.
describe('a .skip test is exempt, and disclosed, not checked (#1669)', () => {
  it('reports no VAC finding on a vacuous .skip test', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('saves', () => { expect(save(1)).toBe(1); });\n` +
        `it.skip('parked', () => { expect(1).toBe(1); });\n` +
        `test.skip('parked too', () => { expect(true).toBe(true); });\n`,
    );
    expect(r.findings).toEqual([]);
  });

  it('takes a .skip test out of `checked` and lists it as a skip', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `it('saves', () => { expect(save(1)).toBe(1); });\n` +
        `it.skip('parked', () => { expect(1).toBe(1); });\n`,
    );
    expect(r.checked).toBe(1);
    const skip = r.skipped?.find((s) => s.name.includes('(parked)'));
    expect(skip?.reason).toMatch(/\.skip/);
  });

  it('abstains on a file whose only tests are .skip, rather than passing', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it.skip('parked', () => { expect(save(1)).toBe(1); });\n`,
    );
    expect(r.checked).toBe(0);
    expect(gateOutcome(r, 'advisory').abstained).toBe(true);
  });

  it('still scans an .only test, which does run', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS + `it.only('focused', () => { expect(1).toBe(1); });\n`,
    );
    expect(r.checked).toBe(1);
    expect(rules(r.findings)).toContain('VAC-001');
  });

  it('reports nothing on the unquarantine fixture whose .skip test is vacuous', () => {
    const fixture = fileURLToPath(
      new URL(
        '../../agents/skills/test/fixtures/unquarantine/suite/tests/orders/reservations.spec.js',
        import.meta.url,
      ),
    );
    const r = scanVacuity(fixture);
    expect(r.findings).toEqual([]);
    expect(r.checked).toBe(0);
    expect(r.skipped).toHaveLength(3);
  });
});

// #1686. Only a declaration's OWN `.skip` marked a test skipped, so a vacuous
// `it` inside `describe.skip`/`xdescribe` -- which never runs -- drew VAC
// findings and counted as checked. And `xit`, `xtest` and `.skip.each` were not
// declarations at all, so their body ran on into the real test above and its
// VAC-001 landed on that test's name.
describe('every skip form is exempt, and disclosed (#1686)', () => {
  const REAL = `it('real', () => { expect(save(1)).toBe(1); });\n`;
  const skippedNames = (r: ReturnType<typeof scan>) =>
    (r.skipped ?? []).map((s) => s.name);

  it.each([
    ['describe.skip', 'describe.skip'],
    ['xdescribe', 'xdescribe'],
  ])('skips every test inside a %s block', (_l, kw) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        REAL +
        `${kw}('parked suite', () => {\n` +
        `  it('parked', () => { expect(1).toBe(1); });\n` +
        `  it('parked too', () => { expect(true).toBe(true); });\n` +
        `});\n`,
    );
    expect(r.findings).toEqual([]);
    expect(r.checked).toBe(1);
    expect(skippedNames(r).filter((n) => n.includes('(parked'))).toHaveLength(
      2,
    );
  });

  it('still scans a test after the skipped block closes', () => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `describe.skip('parked suite', () => {\n` +
        `  it('parked', () => { expect(save(1)).toBe(1); });\n` +
        `});\n` +
        `it('after', () => { expect(1).toBe(1); });\n`,
    );
    expect(r.checked).toBe(1);
    expect(r.findings.map((f) => [f.rule, f.test])).toContainEqual([
      'VAC-001',
      'after',
    ]);
  });

  // #1703 items 3 and 4. A `)` that is not code must not end the block early,
  // and a block that never ends, or is only a comment, must not hide a test.
  it.each([
    ['a regex', `const re = /\\)/;`],
    ['a regex after a space', `const re =  /[)]/;`],
    ['a regex as the last argument', `save(/[)]/);`],
    ['two divisions', `save((4 / 2) + 8 / 2);`],
    ['a line comment', `// a stray )`],
    ['a block comment', `/* a stray ) */`],
    ['nested calls', `beforeEach(() => save(save(1)));`],
  ])('keeps a skipped block whole across %s', (_l, line) => {
    const r = scan(
      'a.test.ts',
      IMPORTS +
        `describe.skip('parked suite', () => {\n` +
        `  ${line}\n` +
        `  it('parked', () => { expect(1).toBe(1); });\n` +
        `});\n` +
        REAL,
    );
    expect(r.findings).toEqual([]);
    expect(r.checked).toBe(1);
    expect(skippedNames(r)).toHaveLength(1);
  });

  it.each([
    ['never closed', `describe.skip('parked suite', () => {\n`, ''],
    ['commented out', `// describe.skip('parked suite', () => {\n`, ''],
    // The `)` of the live suite would close the one in the comment.
    [
      'in a comment beside a live suite',
      `describe( // was describe.skip(\n  'live suite', () => {\n`,
      `});\n`,
    ],
  ])('still scans a test under a describe.skip %s', (_l, head, tail) => {
    const live = `it('live', () => { expect(1).toBe(1); });\n`;
    const r = scan('a.test.ts', IMPORTS + head + live + tail);
    expect(r.checked).toBe(1);
    expect(r.findings.map((f) => [f.rule, f.test])).toContainEqual([
      'VAC-001',
      'live',
    ]);
  });

  it.each([
    ['xit', `xit('parked', () => { expect(1).toBe(1); });\n`],
    ['xtest', `xtest('parked', () => { expect(1).toBe(1); });\n`],
    [
      'it.skip.each',
      `it.skip.each([[1], [2]])('parked %s', () => { expect(1).toBe(1); });\n`,
    ],
    [
      'test.skip.each',
      `test.skip.each([[1]])('parked %s', () => { expect(1).toBe(1); });\n`,
    ],
  ])('recognises %s as a skipped declaration', (_l, decl) => {
    const r = scan('a.test.ts', IMPORTS + REAL + decl);
    // Before #1686 the parked body ran into `real`, and VAC-001 landed there.
    expect(r.findings).toEqual([]);
    expect(r.checked).toBe(1);
    expect(skippedNames(r).some((n) => n.includes('(parked'))).toBe(true);
  });
});

describe('a file that starts with a blank line', () => {
  it('scans to a result instead of hanging', () => {
    const real = String.prototype.lastIndexOf;
    const spun = new Error('look-back did not terminate');
    let calls = 0;
    const spy = vi
      .spyOn(String.prototype, 'lastIndexOf')
      .mockImplementation(function (
        this: string,
        ...args: Parameters<string['lastIndexOf']>
      ) {
        calls += 1;
        if (calls > 100_000) throw spun;
        return real.apply(this, args);
      });
    let hung = false;
    try {
      scan('test_lead.py', '\ndef test_a():\n    assert 1 == 2\n');
    } catch (err) {
      if (err !== spun) throw err;
      hung = true;
    } finally {
      spy.mockRestore();
    }
    expect(hung).toBe(false);
  });
});
