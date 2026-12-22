/**
 * The `wired` static level (wildcat D5): a placed test file is wired when a
 * CI job on `pull_request`, `push` or `schedule` runs a command whose runner
 * family and scope cover it, after package scripts are expanded. Only
 * GitHub Actions is read; anything else is listed as unreadable, so a cell
 * it might wire reads static `unknown`, not `files`.
 */
import { readWorkflows, type Unreadable } from './workflows.js';
import { expand, packagesOf } from './scripts.js';
import { commandsOf } from './shell.js';
import { scoped, wiredBy } from './runners.js';

type Read = (rel: string) => string | null;

export interface CiSummary {
  /** Workflow files read. */
  workflows: number;
  /** Jobs on pull_request, push or schedule. */
  jobs: number;
  /** Jobs whose workflow has none of those triggers: never wiring. */
  offTrigger: number;
  /** Configs and jobs that could not be read. */
  unreadable: Unreadable[];
  /** Placed test files a read job runs. */
  wiredFiles: number;
}

export interface Wiring {
  /** Test file to the `<workflow>#<job>` that runs it. */
  byFile: ReadonlyMap<string, string>;
  summary: CiSummary;
}

export function wireFiles(
  tests: readonly string[],
  files: readonly string[],
  read: Read,
): Wiring {
  const ci = readWorkflows(files, read);
  const pkgs = packagesOf(files, read);
  const listed = new Set(files);
  const runs = ci.jobs.flatMap((job) =>
    job.steps
      .flatMap((s) => commandsOf(s.run, s.dir))
      .flatMap((c) => expand(c, pkgs))
      .flatMap((c) => scoped(c, `${job.file}#${job.job}`, listed, read) ?? []),
  );
  const byFile = new Map<string, string>();
  for (const t of tests) {
    const job = wiredBy(t, read(t), runs);
    if (job !== null) byFile.set(t, job);
  }
  const summary = {
    workflows: ci.workflows,
    jobs: ci.jobs.length,
    offTrigger: ci.offTrigger,
    unreadable: ci.unreadable,
    wiredFiles: byFile.size,
  };
  return { byFile, summary };
}
