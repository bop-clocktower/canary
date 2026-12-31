/**
 * What a PR push costs in CI (#1979).
 *
 * Neither defect here makes CI lie. Both make every push cost more than it
 * needs to:
 *
 * 1. A workflow with no `concurrency:` group runs a superseded PR push to the
 *    end. Eight PR-triggered workflows had none, 19 jobs per push. The fix is a
 *    group keyed per PR, cancelling only on `pull_request`. A push to `main`
 *    falls back to its own SHA, so it is never queued behind or cancelled by
 *    anything. The ruleset reads the check on the PR's current head, and that
 *    run is the one that is never cancelled, so a cancelled superseded run
 *    hides nothing.
 *
 * 2. Twelve of the fifteen jobs that run `npm ci` restored no npm cache. Each
 *    cold install is a full set of registry fetches (#1899 was a registry
 *    failure that turned required checks red). A job that holds a write
 *    token, runs on `pull_request_target`, or builds something that gets
 *    published stays uncached on purpose: restoring a cache entry some other
 *    run wrote would put that run's bytes in front of the credential or the
 *    artifact (#1977). Every `npm ci` job must be in exactly one of the two
 *    lists below, so a new one forces the decision.
 *
 * Offline: parses `.github/workflows/*.yml` as data.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './required-checks-testkit.js';

const WORKFLOW_DIR = join(REPO_ROOT, '.github', 'workflows');

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  'working-directory'?: string;
}
interface Job {
  permissions?: unknown;
  steps?: Step[];
}
interface Concurrency {
  group?: string;
  'cancel-in-progress'?: unknown;
}
interface Workflow {
  on?: unknown;
  true?: unknown;
  permissions?: unknown;
  concurrency?: string | Concurrency;
  jobs?: Record<string, Job>;
}

const workflows: Array<[string, Workflow]> = readdirSync(WORKFLOW_DIR)
  .filter((f) => f.endsWith('.yml'))
  .sort()
  .map((f) => [
    f,
    loadYaml(readFileSync(join(WORKFLOW_DIR, f), 'utf-8')) as Workflow,
  ]);

function events(wf: Workflow): string[] {
  const on = wf.true ?? wf.on;
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on as string[];
  return Object.keys((on ?? {}) as object);
}

// ---------------------------------------------------------------------------
// 1. Concurrency
// ---------------------------------------------------------------------------

/** The exact form #1979 adds. Keyed per PR; a push falls back to its SHA. */
const PER_PR_GROUP =
  '${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}';
const CANCEL_ON_PR_ONLY = "${{ github.event_name == 'pull_request' }}";

/**
 * The per-PR form plus the event (#2090). These workflows also run on
 * `merge_group`, and a queue commit becomes `main`'s commit: keyed on the SHA
 * alone, the queue run and the post-merge push run of that SHA would share a
 * group, so one would wait on or replace the other.
 */
const PER_EVENT_GROUP =
  '${{ github.workflow }}-${{ github.event_name }}-${{ github.event.pull_request.number || github.sha }}';

/** The #1979 workflows that also report a required check on merge_group. */
const MERGE_GROUP_KEYED = [
  'docs-lint.yml',
  'harness-quality.yml',
  'harness-security.yml',
  'harness.yml',
  'validate-plugin.yml',
];

const GROUPED_BY_1979 = [
  'changelog-entry.yml',
  'docs-lint.yml',
  'dogfood.yml',
  'harness-quality.yml',
  'harness-security.yml',
  'validate-plugin.yml',
  'workflow-lint.yml',
];

/** A key that differs per PR on a `pull_request` event. */
const PER_PR_KEY =
  /\$\{\{[^}]*\bgithub\.(?:event\.pull_request\.number|ref|head_ref)\b/;

function concurrencyOf(wf: Workflow): Concurrency | undefined {
  const c = wf.concurrency;
  return typeof c === 'string' ? { group: c } : c;
}

/** Whether a run of this workflow on a non-PR event can be cancelled. */
function cancelsOutsidePrs(wf: Workflow): boolean {
  const cancel = concurrencyOf(wf)?.['cancel-in-progress'];
  if (cancel === undefined || cancel === false) return false;
  if (cancel === CANCEL_ON_PR_ONLY) return false;
  return events(wf).some((e) => e !== 'pull_request');
}

describe('#1979 a superseded PR push is cancelled', () => {
  // leak-gate.yml runs on `pull_request_target` and keeps a NON-cancelling
  // group on purpose (#1582), so it is out of this set by its trigger.
  const prWorkflows = workflows.filter(([, wf]) =>
    events(wf).includes('pull_request'),
  );

  it('finds the PR-triggered workflows (zero would pass vacuously)', () => {
    const names = prWorkflows.map(([f]) => f);
    expect(names.length).toBeGreaterThanOrEqual(12);
    expect(names).toEqual(expect.arrayContaining(GROUPED_BY_1979));
    expect(names).not.toContain('leak-gate.yml');
  });

  it.each(prWorkflows.map(([f, wf]) => [f, wf] as const))(
    '%s declares a group keyed per PR that cancels on pull_request',
    (_file, wf) => {
      const c = concurrencyOf(wf);
      expect(c?.group).toMatch(PER_PR_KEY);
      expect(c?.['cancel-in-progress']).toBeTruthy();
    },
  );

  it.each(GROUPED_BY_1979)('%s uses the per-PR, PR-only-cancel form', (f) => {
    const wf = workflows.find(([name]) => name === f)![1];
    expect(concurrencyOf(wf)).toEqual({
      group: MERGE_GROUP_KEYED.includes(f) ? PER_EVENT_GROUP : PER_PR_GROUP,
      'cancel-in-progress': CANCEL_ON_PR_ONLY,
    });
  });

  it('leak-gate.yml keeps its non-cancelling group (#1582)', () => {
    const wf = workflows.find(([name]) => name === 'leak-gate.yml')![1];
    expect(concurrencyOf(wf)?.['cancel-in-progress']).toBe(false);
  });

  // Scoped to PR-check workflows, whose push run is the post-merge record of
  // a merged SHA. A group keyed on `github.ref` with an unconditional cancel
  // lets two close merges to `main` share `refs/heads/main`, so the second
  // cancels the first and the first SHA never gets a finished run (#2024).
  // schedule-watchdog.yml cancels on a static group by design: only the newest
  // staleness reading matters, and it reports no PR check.
  const pushPrWorkflows = prWorkflows.filter(([, wf]) =>
    events(wf).includes('push'),
  );

  it('finds the PR workflows that also run on push (zero would pass vacuously)', () => {
    const names = pushPrWorkflows.map(([f]) => f);
    expect(names).toEqual(
      expect.arrayContaining(['browser-e2e.yml', 'harness-quality.yml']),
    );
  });

  it('no PR workflow can cancel a push run (#2024)', () => {
    const cancellers = pushPrWorkflows
      .filter(([, wf]) => cancelsOutsidePrs(wf))
      .map(([f]) => f);
    expect(cancellers).toEqual([]);
  });

  // browser-e2e.yml also runs on workflow_dispatch. A dispatch has no PR
  // number, so it keys on its SHA, and the cancel expression is false for it.
  it.each(['browser-e2e.yml', 'harness-quality.yml'])(
    '%s uses the per-PR, PR-only-cancel form (#2024)',
    (f) => {
      const wf = workflows.find(([name]) => name === f)![1];
      expect(concurrencyOf(wf)).toEqual({
        group: MERGE_GROUP_KEYED.includes(f) ? PER_EVENT_GROUP : PER_PR_GROUP,
        'cancel-in-progress': CANCEL_ON_PR_ONLY,
      });
    },
  );
});

// ---------------------------------------------------------------------------
// 2. npm cache
// ---------------------------------------------------------------------------

/** Jobs that restore the npm cache, keyed `file job`. */
const CACHED = [
  'batwoman.yml audit',
  'browser-e2e.yml e2e',
  'canary-check.yml check',
  'dogfood.yml broken-main',
  'dogfood.yml doctor',
  'dogfood.yml flake-check',
  'dogfood.yml fleet-health',
  'dogfood.yml katana',
  'dogfood.yml review-test',
  'dogfood.yml skill-surfaces',
  'guardian-precision.yml precision',
  'guardian-queue.yml guardian',
  'harness-quality.yml npm-validate',
  'harness-quality.yml skills-validate',
  'harness-quality.yml ts-validate',
  'site-build.yml build',
  'site-deploy.yml journeys',
  'site-journeys.yml journeys',
  'verify-windows.yml windows',
];

/** Jobs that run `npm ci` and deliberately restore no cache, with why. */
const UNCACHED: Record<string, string> = {
  'release.yml publish':
    'holds id-token: write and publishes to npm (#1977, PR #1991)',
  'guardian.yml guardian':
    'holds pull-requests: write, which posts the guardian comment',
  'guardian.yml mutation': 'holds pull-requests: write (workflow-level)',
  'site-deploy.yml build':
    'builds the site the deploy job publishes, and reads the leak denylist secret',
};

const NPM_CI = /\bnpm(?:\s+--prefix[=\s]+\S+)?\s+ci(?![\w-])/;

/** The directories one step runs `npm ci` in. */
function stepInstallDirs(step: Step): string[] {
  const wd = step['working-directory'] ?? '.';
  return (step.run ?? '')
    .split(/\n|&&|;/)
    .filter((cmd) => NPM_CI.test(cmd))
    .map((cmd) => /--prefix[=\s]+(\S+)/.exec(cmd)?.[1] ?? wd);
}

/** The directories a job runs `npm ci` in, repo-relative. */
function installDirs(job: Job): string[] {
  return [...new Set((job.steps ?? []).flatMap(stepInstallDirs))].sort();
}

const npmCiJobs = workflows.flatMap(([file, wf]) =>
  Object.entries(wf.jobs ?? {})
    .filter(([, job]) => installDirs(job).length > 0)
    .map(([id, job]) => ({ key: `${file} ${id}`, file, wf, job })),
);

function setupNode(job: Job): Step[] {
  return (job.steps ?? []).filter((s) =>
    /^actions\/setup-node@/.test(s.uses ?? ''),
  );
}

/** Whether any scope the job runs with is write, or is the publish token. */
function holdsWrite(wf: Workflow, job: Job): boolean {
  const perms = job.permissions ?? wf.permissions;
  if (perms === undefined || perms === 'write-all') return true;
  if (typeof perms !== 'object' || perms === null) return false;
  return Object.values(perms as Record<string, string>).includes('write');
}

describe('#1979 npm installs restore a cache unless the job is sensitive', () => {
  it('finds every job that runs npm ci (zero would pass vacuously)', () => {
    expect(npmCiJobs.length).toBe(23);
  });

  it('classifies every npm ci job exactly once', () => {
    const classified = [...CACHED, ...Object.keys(UNCACHED)].sort();
    expect(npmCiJobs.map((j) => j.key).sort()).toEqual(classified);
    expect(CACHED.filter((k) => k in UNCACHED)).toEqual([]);
  });

  it.each(CACHED)('%s caches npm keyed on the lockfiles it installs', (key) => {
    const { job } = npmCiJobs.find((j) => j.key === key)!;
    const [first] = setupNode(job);
    expect(first?.with?.cache).toBe('npm');
    const paths = String(first?.with?.['cache-dependency-path'] ?? '')
      .split('\n')
      .filter(Boolean)
      .sort();
    expect(paths).toEqual(
      installDirs(job).map((d) => join(d, 'package-lock.json')),
    );
  });

  it.each(Object.entries(UNCACHED))('%s restores no cache (%s)', (key) => {
    const { job } = npmCiJobs.find((j) => j.key === key)!;
    // An npm cache only: site-deploy.yml restores its run history with
    // actions/cache, which holds no package bytes.
    const cached = (job.steps ?? []).filter(
      (s) =>
        (/^actions\/cache(?:\/restore)?@/.test(s.uses ?? '') &&
          /\.npm\b|node_modules/.test(String(s.with?.path ?? ''))) ||
        (/^actions\/setup-node@/.test(s.uses ?? '') &&
          s.with?.cache !== undefined),
    );
    expect(cached).toEqual([]);
  });

  it('no job that holds a write scope or runs on pull_request_target caches', () => {
    const sensitive = npmCiJobs
      .filter(
        ({ wf, job }) =>
          holdsWrite(wf, job) || events(wf).includes('pull_request_target'),
      )
      .map((j) => j.key);
    expect(sensitive.length).toBeGreaterThan(0);
    expect(sensitive.filter((k) => CACHED.includes(k))).toEqual([]);
  });

  it('only the first setup-node step of a cached job sets the cache', () => {
    const extra = npmCiJobs
      .filter(({ key }) => CACHED.includes(key))
      .flatMap(({ key, job }) =>
        setupNode(job)
          .slice(1)
          .filter((s) => s.with?.cache !== undefined)
          .map(() => key),
      );
    expect(extra).toEqual([]);
  });
});

describe('the install-directory reader', () => {
  it.each([
    ['npm ci', undefined, ['.']],
    ['npm ci', 'ts', ['ts']],
    ['npm --prefix npm ci', undefined, ['npm']],
    ['npm ci --prefix ts && npm run build --prefix ts', undefined, ['ts']],
    ['npm install --prefix "$T" x', undefined, []],
    ['npm run ci-check', undefined, []],
  ])('%s (wd %s) installs in %j', (run, wd, dirs) => {
    const step: Step = wd ? { run, 'working-directory': wd } : { run };
    expect(installDirs({ steps: [step] })).toEqual(dirs);
  });
});
