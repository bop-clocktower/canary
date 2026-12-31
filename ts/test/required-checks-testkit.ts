/**
 * The one reader for `.github/required-checks.json` (#1122, #1123, #1144).
 *
 * The manifest is PRIMARY for the required set (ADR 0011), and prose that
 * restates it — a guide listing what blocks a merge, a skill telling a fork how
 * to configure those workflows — is a copy that drifts silently unless a test
 * reads both. This kit is what such a test reads the manifest through, so the
 * doc tests and the manifest can never disagree about what "required" means.
 *
 * Two rules, both from #1144:
 *
 * - `required` and `advisory` are read by NAME, never by flattening every
 *   top-level array. A flatten-everything reader once counted the 9 advisory
 *   rows as required.
 * - A missing, non-array, or empty `required` section THROWS. Returning `[]`
 *   would let every caller compare its doc against an empty set and pass — a
 *   zero denominator that reads as green. It fails here, once, for everyone.
 *
 * `required-checks-testkit.test.ts` enforces that no other test opens the file.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';

export const REPO_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

type RequiredEntry = {
  check: string;
  workflow: string;
  /** The producer on `merge_group`, when it is not `workflow` (guardian). */
  mergeGroupWorkflow?: string;
};
type AdvisoryEntry = RequiredEntry & { reason: string };

/**
 * The parsed manifest. Callers that need a section other than `required` or
 * `advisory` (externalStatuses, rulesetRules, reviews, mergePolicy) name its
 * shape as `T`; the file is still read in exactly one place.
 */
export function readRequiredChecksManifest<
  T extends object = Record<string, unknown>,
>(): T {
  return JSON.parse(
    readFileSync(join(REPO_ROOT, '.github', 'required-checks.json'), 'utf-8'),
  ) as T;
}

/** The rows of one named section, each carrying a non-empty `check`. */
function section(manifest: unknown, key: string): Record<string, unknown>[] {
  const rows = (manifest as Record<string, unknown> | null)?.[key];
  if (!Array.isArray(rows)) {
    throw new Error(
      `.github/required-checks.json: the \`${key}\` section is missing or not an array`,
    );
  }
  for (const row of rows as Record<string, unknown>[]) {
    if (typeof row?.check !== 'string' || row.check.length === 0) {
      throw new Error(
        `.github/required-checks.json: a \`${key}\` section row has no check name`,
      );
    }
  }
  return rows as Record<string, unknown>[];
}

/** The manifest's `required` entries, exactly as declared. Never empty. */
export function requiredEntries(
  manifest: unknown = readRequiredChecksManifest(),
): RequiredEntry[] {
  const rows = section(manifest, 'required');
  if (rows.length === 0) {
    throw new Error(
      '.github/required-checks.json: the `required` section is empty — a zero denominator is an abstention, not a pass',
    );
  }
  return rows as RequiredEntry[];
}

/**
 * The manifest's `advisory` entries. May be empty — every check promoted is a
 * legitimate state — but the section itself must exist.
 */
export function advisoryEntries(
  manifest: unknown = readRequiredChecksManifest(),
): AdvisoryEntry[] {
  return section(manifest, 'advisory') as AdvisoryEntry[];
}

/** The check names the manifest marks as required — never advisory ones. */
export function requiredCheckNames(
  manifest: unknown = readRequiredChecksManifest(),
): Set<string> {
  return new Set(requiredEntries(manifest).map((e) => e.check));
}

/** Workflow files (e.g. `docs-lint.yml`) producing at least one required check. */
export function requiredWorkflows(): Set<string> {
  return new Set(requiredEntries().map((e) => e.workflow));
}

// Parsed views of `.github/workflows/*.yml`, for tests that pin CI wiring. A
// whole-file substring match also hits comments, so it cannot fail (#2098).

export const WORKFLOW_DIR = join(REPO_ROOT, '.github', 'workflows');

export interface Step {
  id?: string;
  name?: string;
  run?: string;
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
  'continue-on-error'?: boolean;
}
export interface Job {
  steps?: Step[];
}
export interface Trigger {
  paths?: string[];
  /** `push.branches`, read by the post-merge-detection assertions. */
  branches?: string[];
}
export interface Workflow {
  on?: Record<string, Trigger | unknown>;
  /** YAML 1.1 parses the bare `on:` key as boolean true. */
  true?: Record<string, Trigger | unknown>;
  jobs?: Record<string, Job>;
}

export function loadWorkflow(file: string): Workflow {
  return loadYaml(readFileSync(join(WORKFLOW_DIR, file), 'utf-8')) as Workflow;
}

/** Every step of every job, in file order. */
export function stepsOf(wf: Workflow): Step[] {
  return Object.values(wf.jobs ?? {}).flatMap((job) => job.steps ?? []);
}

/** Every `run:` script in the workflow, as raw text. */
export function runBlocks(wf: Workflow): string[] {
  return stepsOf(wf).flatMap((s) => (typeof s.run === 'string' ? [s.run] : []));
}

/**
 * Join continuation lines so a `git push … || \n  echo …` pair reads as one
 * logical line. Without this the swallow check misses every wrapped instance —
 * which is how all of them were written.
 */
export function logicalLines(script: string): string[] {
  return script
    .replace(/\\\r?\n\s*/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** The shell lines a workflow actually executes: comment lines are dropped. */
export function commandLines(wf: Workflow): string[] {
  return (
    runBlocks(wf)
      // A comment ends a `\` continuation, so it becomes the no-op `:` before
      // the lines are joined rather than being removed afterwards.
      .flatMap((script) => logicalLines(script.replace(/^[ \t]*#.*$/gm, ':')))
      .filter((line) => line !== ':')
  );
}
