/**
 * The leak gate runs under base-repo secrets on fork PRs, so its workflow must
 * never execute head code (#843, ADR 0023).
 *
 * `pull_request_target` + secrets is the classic pwn-request shape, and the
 * platform does not enforce the safe half of it: only this workflow's shape
 * does. ADR 0023 asks for that invariant to be a test rather than a review
 * habit. Each assertion below maps to one of its numbered rules:
 *
 *   1. checkout is the base ref only — no `ref:` / `repository:` override
 *   2. head commits are data — no `git checkout|switch|worktree|archive|reset`
 *   3. the scanner that runs is base's, reading head as blobs
 *   4. no install, build, or head-keyed cache
 *   5. minimal permissions
 *
 * plus: no `${{ }}` inside a `run:` script (event values reach the shell only
 * through `env:`), and the staged migration (see below), which ends with
 * leak-gate.yml as the required context's only producer. A required context
 * with no producer blocks every PR forever, and a second producer that cannot
 * read the secret keeps every fork PR red.
 *
 * Offline: parses YAML and JSON. Never executes a workflow.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { advisoryEntries, requiredEntries } from './required-checks-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW_DIR = join(REPO_ROOT, '.github', 'workflows');
const CHECK = 'No removed-symbol or proprietary leaks';
const WORKFLOW = 'leak-gate.yml';
/** leak-gate.yml's step-1 job name, retired by step 2a (#843). */
const TRANSITIONAL_CHECK = 'Leak gate (pull_request_target, transitional)';
/**
 * The only `ref:` the checkout may carry: main's tip on merge_group, the
 * event default ('') everywhere else. A fixed string, never a payload field.
 */
const TRUSTED_QUEUE_REF =
  "${{ github.event_name == 'merge_group' && 'refs/heads/main' || '' }}";

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}
interface Job {
  name?: string;
  if?: string;
  permissions?: unknown;
  steps?: Step[];
}
interface Workflow {
  on?: Record<string, unknown>;
  true?: Record<string, unknown>;
  permissions?: unknown;
  jobs?: Record<string, Job>;
}

function load(file: string): Workflow {
  return loadYaml(readFileSync(join(WORKFLOW_DIR, file), 'utf-8')) as Workflow;
}

const wf = load(WORKFLOW);
const triggers = (wf.true ?? wf.on ?? {}) as Record<string, unknown>;
const jobs = Object.values(wf.jobs ?? {});
const steps = jobs.flatMap((j) => j.steps ?? []);
const gateJob = jobs[0];
// Through the testkit (#1144): one reader, and an empty `required` throws.
const manifest = { required: requiredEntries(), advisory: advisoryEntries() };

describe('leak gate workflow is fork-reachable (#843)', () => {
  it('runs on pull_request_target, not pull_request', () => {
    expect(Object.keys(triggers)).toContain('pull_request_target');
    expect(Object.keys(triggers)).not.toContain('pull_request');
  });

  it('is not path-filtered on the PR trigger (it is required)', () => {
    const prt = triggers['pull_request_target'] as Record<
      string,
      unknown
    > | null;
    expect(prt?.['paths']).toBeUndefined();
    expect(prt?.['paths-ignore']).toBeUndefined();
    expect(prt?.['branches']).toBeUndefined();
  });

  it('reports on every PR push (the sole producer of a required context)', () => {
    // Since step 2b nothing else reports CHECK, so dropping `synchronize`
    // here would leave every PR's newest commit without the required check:
    // a merge deadlock that the PR making the edit could not even see.
    const prt = triggers['pull_request_target'] as { types?: string[] } | null;
    if (prt?.types === undefined) return; // GitHub's defaults cover all three
    expect(prt.types).toEqual(
      expect.arrayContaining(['opened', 'synchronize', 'reopened']),
    );
  });

  it('still runs on push to main (post-merge detection)', () => {
    const push = triggers['push'] as { branches?: string[] } | null;
    expect(push?.branches).toContain('main');
  });

  /*
   * Staged migration (#843). `pull_request_target` runs the workflow as it
   * exists on the BASE branch, so on the PR that changes leak-gate.yml the
   * change cannot report. Moving the required context in one PR left it
   * permanently missing and unmergeable (ruleset 16189198 has no bypass).
   *
   * Step 1 (#948) added leak-gate.yml under a distinct, advisory name.
   * Step 2a (#1115) renamed that job to CHECK while docs-lint.yml kept
   * producing it, so both workflows reported CHECK for a window.
   * Step 2b (this state) deletes the docs-lint.yml job and points the
   * manifest at leak-gate.yml. On the 2b PR itself, main's leak-gate.yml
   * already reports CHECK, so the context never loses its producer.
   */
  it('step 2b: the manifest names leak-gate.yml as the producer', () => {
    const entry = manifest.required.find((r) => r.check === CHECK);
    expect(entry?.workflow).toBe(WORKFLOW);
  });

  it('step 2b: leak-gate.yml is the only workflow that produces the context', () => {
    const producers = readdirSync(WORKFLOW_DIR)
      .filter((f) => /\.ya?ml$/.test(f))
      .filter((f) =>
        Object.entries(load(f).jobs ?? {}).some(
          ([id, j]) => (j.name ?? id) === CHECK,
        ),
      );
    // Non-empty by construction: a zero-producer result would also fail here.
    expect(producers).toEqual([WORKFLOW]);
  });

  it('step 2b: only leak-gate.yml runs the leak scanner', () => {
    const scanners = readdirSync(WORKFLOW_DIR)
      .filter((f) => /\.ya?ml$/.test(f))
      .filter((f) =>
        Object.values(load(f).jobs ?? {})
          .flatMap((j) => j.steps ?? [])
          .some((s) => s.run?.includes('check_removed_symbols.mjs')),
      );
    // Non-empty by construction: losing the scanner entirely also fails.
    expect(scanners).toEqual([WORKFLOW]);
  });

  it('step 2a: leak-gate.yml has exactly one job, named the required context', () => {
    expect(jobs.length).toBe(1);
    expect(gateJob?.name).toBe(CHECK);
    expect(gateJob?.if).toBeUndefined();
  });

  it('step 2a: the transitional name is retired from workflows and manifest', () => {
    for (const file of [WORKFLOW, 'docs-lint.yml']) {
      const names = Object.values(load(file).jobs ?? {}).map((j) => j.name);
      expect(names, file).not.toContain(TRANSITIONAL_CHECK);
    }
    const listed = [...manifest.required, ...manifest.advisory].map(
      (c) => c.check,
    );
    expect(listed).not.toContain(TRANSITIONAL_CHECK);
  });
});

describe('leak gate never executes head code under secrets (ADR 0023)', () => {
  it('has steps to inspect (zero denominator is an abstention)', () => {
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter((s) => s.run).length).toBeGreaterThan(0);
  });

  it('rule 5: permissions are exactly contents + pull-requests read', () => {
    // pull-requests: read is for one API read only: the decide step's lookup
    // of which PRs contain the head commit (#1582). No write scope, ever.
    expect(wf.permissions).toEqual({
      contents: 'read',
      'pull-requests': 'read',
    });
    for (const job of jobs) expect(job.permissions).toBeUndefined();
  });

  it('rule 1: every checkout is the base ref, without persisted credentials', () => {
    const checkouts = steps.filter((s) =>
      s.uses?.startsWith('actions/checkout'),
    );
    expect(checkouts.length).toBe(1);
    for (const s of checkouts) {
      // The one allowed `ref:`: main's tip on merge_group, and the event
      // default (empty) on every other trigger. See TRUSTED_QUEUE_REF.
      if (s.with?.['ref'] !== undefined)
        expect(s.with['ref']).toBe(TRUSTED_QUEUE_REF);
      expect(s.with?.['repository']).toBeUndefined();
      expect(s.with?.['persist-credentials']).toBe(false);
    }
  });

  it('rule 2/4: no script checks out, archives, installs, or builds', () => {
    const forbidden =
      /\bgit\s+(checkout|switch|worktree|archive|reset|restore|clone|submodule)\b|\b(npm|pnpm|yarn)\s+(i|install|ci|run|exec)\b|\bnpx\b|\bmake\b/;
    for (const s of steps) {
      if (s.run) expect(s.run, s.name).not.toMatch(forbidden);
    }
  });

  it('rule 4: no dependency cache keyed on head files', () => {
    for (const s of steps.filter((x) => x.uses?.startsWith('actions/setup-'))) {
      expect(s.with?.['cache']).toBeUndefined();
    }
    expect(steps.some((s) => s.uses?.startsWith('actions/cache'))).toBe(false);
  });

  it('only first-party actions are used', () => {
    for (const s of steps.filter((x) => x.uses)) {
      expect(s.uses).toMatch(/^actions\/(checkout|setup-node)@/);
    }
  });

  it('no run: script interpolates an expression (event data goes via env)', () => {
    for (const s of steps) {
      if (s.run) expect(s.run, s.name).not.toContain('${{');
    }
  });

  it('rule 3: the scan runs base scripts and reads the head commit as blobs', () => {
    const scan = steps.find((s) =>
      s.run?.includes('scripts/check_removed_symbols.mjs'),
    );
    expect(scan).toBeDefined();
    expect(String(scan?.env?.['CANARY_LEAK_SCAN_TREE'])).toContain(
      'github.event.pull_request.head.sha',
    );
    expect(String(scan?.env?.['CANARY_PROPRIETARY_DENYLIST'])).toContain(
      'secrets.CANARY_PROPRIETARY_DENYLIST',
    );
  });

  it('secrets appear only on the scan step', () => {
    const withSecrets = steps.filter((s) =>
      JSON.stringify(s).includes('secrets.'),
    );
    expect(withSecrets.length).toBe(1);
    expect(withSecrets[0]?.run).toContain('check_removed_symbols.mjs');
  });
});

/**
 * merge_group (ADR 0011 and ADR 0023 addenda, 2026-12-22). The queue commit is
 * a PR's code, possibly a fork's once a maintainer queues it, and the run has
 * the secret. So it gets the pull_request_target treatment: the checkout is
 * TRUSTED code, main's tip (never `merge_group.base_sha`, which can be another
 * unmerged queue entry, and never the queue ref the event defaults to), and
 * the queue commit is fetched as data and read as blobs.
 *
 * What no file can fix: a merge_group run uses the workflow file FROM THE
 * QUEUE COMMIT, so a queued PR could edit this file itself. No settings step
 * closes that either; review of workflow changes is the control.
 */
describe('leak gate scans the merge_group commit as data (ADR 0023)', () => {
  const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout'));
  const fetch = steps.find((s) => s.name?.startsWith('Fetch the PR head'));
  const scan = steps.find((s) =>
    s.run?.includes('scripts/check_removed_symbols.mjs'),
  );

  it('runs on merge_group', () => {
    expect(Object.keys(triggers)).toContain('merge_group');
  });

  // The queue commit becomes main's commit, so the post-merge push run has
  // the same SHA. Keyed on the SHA alone, the push would queue behind the
  // queue run, or a pending one would be replaced (#2090).
  it('keys its concurrency group on the event too', () => {
    const c = (wf as { concurrency?: { group?: string } }).concurrency;
    expect(c?.group).toMatch(/github\.event_name\b[\s\S]*github\.sha/);
    expect(c?.group).toMatch(/^leak-gate-\$\{\{ github\.event_name \}\}-/);
  });

  it('checks out main, not the queue commit, on merge_group', () => {
    expect(checkout?.with?.['ref']).toBe(TRUSTED_QUEUE_REF);
    const ref = String(checkout?.with?.['ref']);
    expect(ref).not.toMatch(
      /merge_group\.(head|base)_(sha|ref)|github\.(sha|ref)\b/,
    );
  });

  it('fetches the queue commit as data on merge_group', () => {
    expect(fetch).toBeDefined();
    expect(fetch!.if).toMatch(/github\.event_name == 'merge_group'/);
    expect(String(fetch!.env?.['PR_HEAD_SHA'])).toContain(
      'github.event.merge_group.head_sha',
    );
    // Shape-checked before use: hex only, full 40 characters.
    expect(fetch!.run).toMatch(/\*\[!0-9a-f\]\*/);
    expect(fetch!.run).toMatch(/-ne 40/);
  });

  it('shape-checks the queue base too, since it bounds the authorship range', () => {
    expect(String(fetch!.env?.['QUEUE_BASE_SHA'])).toContain(
      'github.event.merge_group.base_sha',
    );
    expect(fetch!.run).toContain('QUEUE_BASE_SHA');
  });

  it('scans the queue commit through the blob reader and its own range', () => {
    expect(String(scan?.env?.['CANARY_LEAK_SCAN_TREE'])).toContain(
      'github.event.merge_group.head_sha',
    );
    const range = String(scan?.env?.['CANARY_AUTHOR_SCAN_RANGE']);
    expect(range).toContain('github.event.merge_group.base_sha');
    expect(range).toContain('github.event.merge_group.head_sha');
  });

  it("says in its header that merge_group runs the queue commit's workflow file", () => {
    const header = readFileSync(join(WORKFLOW_DIR, WORKFLOW), 'utf-8').split(
      '\non:',
    )[0];
    expect(header).toMatch(/workflow file FROM THE\s+(#\s+)?QUEUE COMMIT/);
    // No settings step closes it: queue runs are on
    // refs/heads/gh-readonly-queue/main/*, so a main-only environment starves
    // the gate and one that allows queue refs re-exposes the secret (#2090
    // review). Review is the control, and rotation is the response.
    expect(header).not.toMatch(/environment whose deployment branches/);
    expect(header).toMatch(/CODEOWNERS/);
    expect(header).toMatch(/rotat/i);
  });
});

describe('leak gate names its Actions event policy dependency (#1840)', () => {
  // Since 2026-12-02 GitHub blocks `pull_request_target` in public repos
  // unless a repository Actions event policy allows it. That policy lives in
  // repo settings, which no file here can express, so the header is the only
  // in-repo trace. Without it, a startup_failure with zero jobs reads as a
  // workflow-file bug. This checks the comment, NOT the live policy: green
  // here does not prove the policy exists.
  const header = readFileSync(join(WORKFLOW_DIR, WORKFLOW), 'utf-8').split(
    '\non:',
  )[0];

  it('says pull_request_target needs an explicit Actions event policy', () => {
    expect(header).toMatch(/Actions event policy/);
    expect(header).toMatch(/startup_failure/);
    expect(header).toContain('#1840');
  });
});
