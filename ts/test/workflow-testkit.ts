/** Parsed views of `.github/workflows/*.yml`, for tests that pin CI wiring. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';

export const WORKFLOW_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '.github',
  'workflows',
);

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
