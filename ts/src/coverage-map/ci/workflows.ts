/**
 * GitHub Actions workflows for the `wired` static level (wildcat D5): the
 * jobs that run on `pull_request`, `push` or `schedule`, and each `run:`
 * step with its working directory (step, else job, else workflow
 * `defaults.run.working-directory`). A workflow that does not parse, a job
 * that calls a reusable workflow, and another CI system's config are
 * `unreadable` and named, so a cell they might wire reads `unknown`, never
 * a silent `files`. Steps that `uses:` an action are not read. A job or step
 * with a literal `if: false` never runs, so it wires nothing.
 */
import { load as loadYaml } from 'js-yaml';

import { isObj, type Obj } from '../json.js';
import { joinDir } from './shell.js';

interface CiStep {
  run: string;
  dir: string;
}

export interface CiJob {
  file: string;
  job: string;
  steps: CiStep[];
}

export interface Unreadable {
  file: string;
  reason: string;
}

interface CiConfig {
  /** Workflow files that parsed to a mapping. */
  workflows: number;
  /** Jobs on pull_request, push or schedule. */
  jobs: CiJob[];
  /** Jobs in workflows with none of those triggers. */
  offTrigger: number;
  unreadable: Unreadable[];
}

const TRIGGERS: ReadonlySet<string> = new Set([
  'pull_request',
  'push',
  'schedule',
]);
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const OTHER_CI =
  /^(?:\.gitlab-ci\.yml|\.circleci\/config\.yml|Jenkinsfile|azure-pipelines\.yml|bitbucket-pipelines\.yml|\.travis\.yml|\.buildkite\/pipeline\.ya?ml)$/;

export function readWorkflows(
  files: readonly string[],
  read: (rel: string) => string | null,
): CiConfig {
  const out: CiConfig = {
    workflows: 0,
    jobs: [],
    offTrigger: 0,
    unreadable: [],
  };
  for (const file of files) {
    if (OTHER_CI.test(file)) out.unreadable.push(otherCi(file));
    if (WORKFLOW.test(file)) addWorkflow(file, read(file), out);
  }
  return out;
}

const otherCi = (file: string): Unreadable => ({
  file,
  reason: 'another CI system; only GitHub Actions workflows are read',
});

function parse(text: string): unknown {
  try {
    return loadYaml(text);
  } catch {
    return null;
  }
}

function addWorkflow(file: string, text: string | null, out: CiConfig): void {
  const doc = text === null ? null : parse(text);
  if (!isObj(doc)) {
    const reason =
      text === null ? 'could not be read' : 'does not parse to a YAML mapping';
    out.unreadable.push({ file, reason });
    return;
  }
  out.workflows += 1;
  const jobs = isObj(doc.jobs) ? Object.entries(doc.jobs) : [];
  if (!triggersOf(doc.on).some((t) => TRIGGERS.has(t))) {
    out.offTrigger += jobs.length;
    return;
  }
  const dir = defaultDir(doc, '.');
  for (const [id, job] of jobs) addJob(file, id, job, dir, out);
}

function addJob(
  file: string,
  id: string,
  job: unknown,
  dir: string,
  out: CiConfig,
): void {
  if (!isObj(job) || never(job)) return;
  if (typeof job.uses === 'string') {
    const reason = `calls the reusable workflow ${job.uses}, which is not read`;
    out.unreadable.push({ file: `${file}#${id}`, reason });
    return;
  }
  const jobDir = defaultDir(job, dir);
  const list: unknown[] = Array.isArray(job.steps) ? job.steps : [];
  const steps = list.filter(isObj).flatMap((s) => stepOf(s, jobDir));
  out.jobs.push({ file, job: id, steps });
}

/** A literal `if: false` (or `${{ false }}`): the job or step never runs. */
const NEVER = /^\s*(?:\$\{\{\s*false\s*\}\}|false)\s*$/;
const never = (o: Obj): boolean =>
  o.if === false || (typeof o.if === 'string' && NEVER.test(o.if));

/** A `run:` step; its own `working-directory` is relative to the root. */
function stepOf(step: Obj, dir: string): CiStep[] {
  if (typeof step.run !== 'string' || never(step)) return [];
  const wd = step['working-directory'];
  return [
    { run: step.run, dir: typeof wd === 'string' ? joinDir('.', wd) : dir },
  ];
}

/** `defaults.run.working-directory`, else `fallback`. */
function defaultDir(o: Obj, fallback: string): string {
  const run = isObj(o.defaults) ? o.defaults.run : undefined;
  const wd = isObj(run) ? run['working-directory'] : undefined;
  return typeof wd === 'string' ? joinDir('.', wd) : fallback;
}

function triggersOf(on: unknown): string[] {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on))
    return on.filter((t): t is string => typeof t === 'string');
  return isObj(on) ? Object.keys(on) : [];
}
