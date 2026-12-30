/**
 * Gates that would keep reporting green after their denominator collapsed
 * (#1057).
 *
 * The repo states the rule in its own source — `dogfood.yml:304-306`: *"the
 * half verified ZERO items, so it measured nothing. This is not a pass."* —
 * and the leak gate states it again (`leak-gate.yml`, formerly a
 * `docs-lint.yml` job): *"a gate matching zero patterns has verified nothing."*
 * These tests assert that rule where it was not yet applied.
 *
 * Both are INVARIANTS rather than instances, so the next gate to grow the
 * pattern fails here instead of shipping a permanent green.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import {
  SILENT_GATES,
  announcesSkip,
  skipGates,
} from './support/skip-gates-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

interface Step {
  name?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Job {
  name?: string;
  'runs-on'?: string;
  steps?: Step[];
}
interface Workflow {
  jobs?: Record<string, Job>;
}

function loadWorkflow(file: string): Workflow {
  return loadYaml(
    readFileSync(join(REPO_ROOT, '.github', 'workflows', file), 'utf8'),
  ) as Workflow;
}

/**
 * The shell body of the step that renders every Mermaid chart in `docs/wiki`,
 * lifted verbatim out of the workflow so the test exercises the REAL script
 * rather than a paraphrase of it.
 */
function mermaidRunBlock(): string {
  const job = loadWorkflow('docs-lint.yml').jobs?.mermaid;
  const step = job?.steps?.find((s) => s.run?.includes('mermaid-cli'));
  if (!step?.run)
    throw new Error('docs-lint.yml: mermaid render step not found');
  return step.run;
}

describe('#1057 — "Wiki diagrams render" must abstain, not pass, on zero charts', () => {
  /**
   * Executed, not pattern-matched. With an EMPTY `docs/wiki` the loop body
   * never runs, so `npx @mermaid-js/mermaid-cli` is never invoked and this
   * stays hermetic and offline — but every other line of the real step runs.
   *
   * The current denominator in this repo is 1: a single file carries the only
   * mermaid chart in the tree. Deleting or restructuring it converts a
   * REQUIRED check into a permanent green that renders nothing.
   */
  function runWithEmptyWikiDir(): { status: number | null; out: string } {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-denominator-'));
    mkdirSync(join(dir, 'docs', 'wiki'), { recursive: true });
    const r = spawnSync('bash', ['-c', mermaidRunBlock()], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, RUNNER_TEMP: dir },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  }

  it('finds the mermaid render step to check (zero denominator is an abstention)', () => {
    expect(mermaidRunBlock()).toContain('mermaid-cli');
  });

  it('exits non-zero when it found no charts to render', () => {
    expect(runWithEmptyWikiDir().status).not.toBe(0);
  });

  it('annotates the abstention so the reason is visible in the run log', () => {
    expect(runWithEmptyWikiDir().out).toMatch(/::error::/);
  });
});

describe('#1057, #2095 — a skip behind a condition must announce itself', () => {
  /**
   * `const itX = have('x') ? it : it.skip;` turns a missing tool into a silent
   * skip, and so does `describe.skipIf(!BUILT)(...)`. Vitest's default reporter
   * — the one `npm test` and every CI job use — records the whole event as a
   * digit in `N skipped` and never names the test or the reason.
   * `ts/test/abstention-testkit.ts` exists precisely for this (#650); this
   * invariant makes routing through it mandatory, or a listed reason.
   */
  const ROOTS = ['ts/test', 'ts/src', 'agents/skills/test'];

  const files = ROOTS.flatMap((root) =>
    (
      readdirSync(join(REPO_ROOT, root), {
        recursive: true,
        encoding: 'utf8',
      }) as string[]
    )
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.ts') && !f.startsWith('fixtures/'))
      .map((f) => `${root}/${f}`),
  );
  const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
  const gated = files.filter((f) => skipGates(read(f)).length > 0);
  const listed = Object.entries(SILENT_GATES);

  it.each(ROOTS.filter((r) => r !== 'ts/src'))(
    'has gated test files to check under %s',
    (root) => {
      expect(gated.filter((f) => f.startsWith(root))).not.toEqual([]);
    },
  );

  it('reads subfolders too', () => {
    expect(
      files.filter((f) => f.startsWith('agents/skills/test/e2e/')),
    ).not.toEqual([]);
  });

  it.each(gated)(
    '%s announces its skip, or is listed with a reason',
    (file) => {
      const src = read(file);
      const silent = announcesSkip(src)
        ? []
        : skipGates(src).filter((g) => !SILENT_GATES[file]?.gates.includes(g));
      expect(
        silent,
        `${file} can skip without a word. Call reportAbstention() from ` +
          'ts/test/abstention-testkit.ts when the condition holds. If the skip ' +
          'cannot hide anything in a required job, list it in SILENT_GATES in ' +
          'ts/test/support/skip-gates-testkit.ts with the reason.',
      ).toEqual([]);
    },
  );

  it.each(listed)('the listed reason for %s is still needed', (file, entry) => {
    const src = read(file);
    expect(announcesSkip(src)).toBe(false);
    expect([...new Set(skipGates(src))].sort()).toEqual(
      [...entry.gates].sort(),
    );
    expect(entry.reason).not.toBe('');
  });

  // Most listed reasons are "never on ubuntu, as an ordinary user".
  it.each(['ts-validate', 'skills-validate'])(
    '%s runs on ubuntu, outside a container',
    (id) => {
      const job = loadWorkflow('harness-quality.yml').jobs?.[id];
      expect(job?.['runs-on']).toBe('ubuntu-latest');
      expect(job).not.toHaveProperty('container');
    },
  );
});

describe('#2095 — the exit drain of the built CLI is tested in a required job', () => {
  const steps =
    loadWorkflow('harness-quality.yml').jobs?.['skills-validate']?.steps ?? [];
  const drain = steps.findIndex((s) =>
    s.run?.includes('test/bin-exit-flushes-stdout.test.ts'),
  );

  it('runs once the engine is built', () => {
    const build = steps.findIndex((s) => s.run?.includes('run build --prefix'));
    expect(build).toBeGreaterThanOrEqual(0);
    expect(drain).toBeGreaterThan(build);
  });

  it('fails when the build is missing, and hides no failure', () => {
    expect(steps[drain]?.env).toEqual({ CANARY_REQUIRE_DIST: '1' });
    expect(steps[drain]?.run).not.toContain('||');
    expect(steps[drain]).not.toHaveProperty('continue-on-error');
    expect(steps[drain]).not.toHaveProperty('if');
  });
});

describe('finding the gates (#2095)', () => {
  it.each([
    ['it.skipIf', 'it.skipIf(!c)("t", f);', 'skipIf(!c)'],
    ['test.runIf', 'test.runIf(c)("t", f);', 'runIf(c)'],
    ['describe.skipIf', 'describe.skipIf(c)("t", f);', 'skipIf(c)'],
    ['a kept gate', 'const posix = it.skipIf(c);', 'skipIf(c)'],
    ['a modifier first', 'it.concurrent.skipIf(c)("t", f);', 'skipIf(c)'],
    ['a table after it', 'it.skipIf(c).each([1])("t", f);', 'skipIf(c)'],
    ['a table before it', 'it.each([1]).skipIf(c)("t", f);', 'skipIf(c)'],
    [
      'a wrapped condition',
      'it\n  .skipIf(\n    a(")") &&\n    b,\n  )("t", f);',
      'skipIf( a(")") && b, )',
    ],
    ['a ternary', 'const itX = c ? it : it.skip;', 'ternary'],
    [
      'a wrapped ternary',
      'const d = c\n  ? describe\n  : describe.skip;',
      'ternary',
    ],
    ['a reversed ternary', 'const itX = c ? test.skip : test;', 'ternary'],
  ])('sees %s', (_label, source, gate) => {
    expect(skipGates(source)).toEqual([gate]);
  });

  it('sees every gate of a file', () => {
    expect(
      skipGates('it.skipIf(a)("t", f);\nconst x = b ? it : it.skip;\n'),
    ).toEqual(['skipIf(a)', 'ternary']);
  });

  it.each([
    ['a comment', '// it.skipIf(c)("t", f)\n/* c ? it : it.skip */'],
    ['a string', 'const s = "it.skipIf(c)(1) ? it : it.skip";'],
    ['a plain skip', 'it.skip("t", f);'],
    ['a choice with no skip', 'const run = c ? it.fails : it;'],
  ])('leaves %s alone', (_label, source) => {
    expect(skipGates(source)).toEqual([]);
  });

  it.each([
    ['a call', 'if (!c) reportAbstention("x", "y");', true],
    ['a comment', '// reportAbstention("x", "y")', false],
    ['a string', 'const s = "reportAbstention(1)";', false],
    ['an import', 'import { reportAbstention } from "./k.js";', false],
    ['its own definition', 'function reportAbstention(a) {}', false],
    ['another name', 'myreportAbstention("x"); a.reportAbstention();', false],
  ])('reads %s as an announcement: %#', (_label, source, expected) => {
    expect(announcesSkip(source)).toBe(expected);
  });
});
