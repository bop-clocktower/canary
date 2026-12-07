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
      expect(s.with?.['ref']).toBeUndefined();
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
