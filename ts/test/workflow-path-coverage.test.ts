/**
 * A path-filtered workflow gates every file its job reads (#1978).
 *
 * #549 (`workflow-false-green.test.ts`) asks a path-filtered workflow to list
 * its own file. That is necessary, not sufficient: `browser-e2e.yml` listed
 * itself and every glob matched a tracked file, yet a change to the suite's
 * own dependencies skipped the only real-browser run. PR #1881 bumped
 * `agents/skills/package-lock.json` and got no `browser-e2e (real Chromium)`
 * check at all.
 *
 * A hand-kept glob list drifts the next time canary-barda or canary-cry
 * imports something new, so this test DERIVES the job's inputs instead of
 * listing them:
 *
 * - every relative static import, re-export, literal dynamic `import('…')` and
 *   `new URL('…', import.meta.url)` reachable from `agents/skills/test/e2e/`,
 *   walked transitively;
 * - every file a test addresses with `path.join(HERE, '…')`, which is how both
 *   suites name the CLIs they spawn and the fixtures they feed them;
 * - every `node <script>` a workflow step runs, walked the same way;
 * - the manifest and lockfile of every directory the job runs `npm ci` in, and
 *   the files `actions/setup-node` reads (`node-version-file`,
 *   `cache-dependency-path`).
 *
 * Then each input must match a glob in both `pull_request.paths` and
 * `push.paths`. Offline: reads files as text, never runs the suite.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { minimatch } from 'minimatch';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './required-checks-testkit.js';

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  'working-directory'?: string;
}
interface Workflow {
  on?: Record<string, { paths?: string[] } | null>;
  true?: Record<string, { paths?: string[] } | null>;
  jobs?: Record<string, { steps?: Step[] }>;
}

const WORKFLOW = '.github/workflows/browser-e2e.yml';
const E2E_DIR = 'agents/skills/test/e2e';
const CODE = /\.(?:mjs|cjs|js|ts|mts)$/;

/** Relative module specifiers and URL/path literals a source file names. */
function referencedSpecifiers(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    // import x from '…', export { y } from '…', import '…'
    /(?:^|[\s;])(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
    // import('…') with a literal argument
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    // new URL('…', import.meta.url)
    /\bnew\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g,
  ];
  for (const re of patterns)
    for (const m of source.matchAll(re))
      if (m[1]?.startsWith('.')) found.push(m[1]);
  // path.join(HERE, '..', 'x', 'cli.mjs') or path.join(HERE, '../x/cli.mjs'):
  // only when every argument after HERE is a string literal.
  for (const m of source.matchAll(
    /\bpath\.join\(\s*HERE\s*,((?:\s*['"][^'"]*['"]\s*,?)+)\s*\)/g,
  )) {
    const parts = [...(m[1] ?? '').matchAll(/['"]([^'"]*)['"]/g)].map(
      (p) => p[1] ?? '',
    );
    found.push(join('.', ...parts));
  }
  return found;
}

/** Every file under a directory, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.name === 'node_modules') return [];
    return e.isDirectory() ? filesUnder(full) : [full];
  });
}

/** The repo-relative files reachable from `roots`, the roots included. */
function walk(roots: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = roots.map((r) => resolve(REPO_ROOT, r));
  while (queue.length > 0) {
    const abs = queue.pop()!;
    if (!existsSync(abs)) continue;
    if (statSync(abs).isDirectory()) {
      queue.push(...filesUnder(abs));
      continue;
    }
    const rel = relative(REPO_ROOT, abs);
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!CODE.test(abs)) continue;
    for (const spec of referencedSpecifiers(readFileSync(abs, 'utf-8')))
      queue.push(resolve(dirname(abs), spec));
  }
  return seen;
}

function loadWorkflow(): Workflow {
  return loadYaml(readFileSync(join(REPO_ROOT, WORKFLOW), 'utf-8')) as Workflow;
}

/** Inputs the workflow's own steps declare: installs, scripts, Node files. */
function stepInputs(steps: Step[]): string[] {
  const inputs: string[] = [];
  for (const step of steps) {
    const wd = step['working-directory'] ?? '.';
    if (step.uses?.startsWith('actions/setup-node@')) {
      for (const key of ['node-version-file', 'cache-dependency-path']) {
        const v = step.with?.[key];
        if (typeof v === 'string')
          inputs.push(...v.split('\n').filter(Boolean));
      }
    }
    const run = step.run ?? '';
    if (/(?:^|[\s;&|])npm\s+(?:ci|install|i)\b(?![^\n]*--prefix)/m.test(run))
      inputs.push(join(wd, 'package.json'), join(wd, 'package-lock.json'));
    if (/(?:^|[\s;&|])(?:npx\s+)?vitest\b/m.test(run))
      inputs.push(join(wd, 'vitest.config.ts'));
    for (const m of run.matchAll(/(?:^|[\s;&|])node\s+([\w./-]+\.m?js)\b/gm))
      if (m[1]) inputs.push(join(wd, m[1]));
  }
  return inputs;
}

describe('#1978 browser-e2e.yml gates every file its job reads', () => {
  const wf = loadWorkflow();
  const on = (wf.true ?? wf.on ?? {}) as Workflow['on'] & object;
  const steps = Object.values(wf.jobs ?? {}).flatMap((j) => j.steps ?? []);

  const roots = readdirSync(join(REPO_ROOT, E2E_DIR))
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => join(E2E_DIR, f));
  const declared = stepInputs(steps);
  const inputs = [...walk([...roots, ...declared])].sort();

  // A zero denominator would pass the coverage check vacuously. These are the
  // inputs #1978 found outside every glob, so each one proves a different
  // branch of the walker reached them.
  it('derives a non-empty input set that reaches the known dependencies', () => {
    expect(roots.length).toBeGreaterThanOrEqual(2);
    expect(inputs.length).toBeGreaterThan(roots.length);
    expect(inputs).toEqual(
      expect.arrayContaining([
        // path.join(HERE, …) to a spawned CLI, then its imports
        'agents/skills/claude-code/canary-barda/scripts/cli.mjs',
        'agents/skills/lib/contracts/document.mjs',
        'agents/skills/lib/parse-args.mjs',
        'agents/skills/lib/is-main.mjs',
        // `npm ci` in agents/skills
        'agents/skills/package.json',
        'agents/skills/package-lock.json',
        // `node scripts/retry-fetch.mjs` and its import
        'scripts/retry-fetch.mjs',
        'scripts/lib/workflow-command.mjs',
      ]),
    );
  });

  it.each(['pull_request', 'push'])(
    'every input matches a %s.paths glob',
    (event) => {
      const globs = on[event]?.paths ?? [];
      expect(globs.length).toBeGreaterThan(0);
      const uncovered = inputs.filter(
        (f) => !globs.some((g) => minimatch(f, g, { dot: true })),
      );
      expect(uncovered).toEqual([]);
    },
  );
});

describe('the input walker', () => {
  it('reads static, re-exported, dynamic and URL references', () => {
    const src = [
      "import a from './a.mjs';",
      "import { b } from '../b.mjs';",
      "export { c } from './c.mjs';",
      "import './side.mjs';",
      "const d = import('./d.mjs');",
      "const e = new URL('./e.html', import.meta.url);",
      "import fs from 'node:fs';",
      "import { x } from 'vitest';",
    ].join('\n');
    expect(referencedSpecifiers(src)).toEqual(
      expect.arrayContaining([
        './a.mjs',
        '../b.mjs',
        './c.mjs',
        './side.mjs',
        './d.mjs',
        './e.html',
      ]),
    );
    expect(referencedSpecifiers(src)).toHaveLength(6);
  });

  it('reads a literal path.join(HERE, …) in either style', () => {
    const src = [
      "const A = path.join(HERE, '..', '..', 'x', 'cli.mjs');",
      "const B = path.join(HERE, '../fixtures/y.csv');",
      'const C = path.join(HERE, dynamicName);',
    ].join('\n');
    expect(referencedSpecifiers(src)).toEqual([
      '../../x/cli.mjs',
      '../fixtures/y.csv',
    ]);
  });

  it('derives install, script and setup-node inputs from steps', () => {
    expect(
      stepInputs([
        {
          uses: 'actions/setup-node@abc',
          with: {
            'node-version-file': '.nvmrc',
            'cache-dependency-path': 'a/package-lock.json',
          },
        },
        { 'working-directory': 'a', run: 'npm ci' },
        { run: 'node scripts/r.mjs -- npm install --prefix "$T" x' },
        { 'working-directory': 'a', run: 'npx vitest run' },
      ]),
    ).toEqual([
      '.nvmrc',
      'a/package-lock.json',
      'a/package.json',
      'a/package-lock.json',
      'scripts/r.mjs',
      'a/vitest.config.ts',
    ]);
  });
});
