/**
 * The CI job list: GitHub's `actions/runs/<id>/jobs` response, one or more
 * per CI run. One response covers one workflow, and a commit usually starts
 * several, so every `jobs*.json` in the folder is added up.
 */
import { readReport, ReportReadError } from '../history/formats/report-file.js';
import {
  AuditInputError,
  groupBy,
  isObj,
  type Job,
  type Obj,
} from './types.js';

interface JobList {
  jobs: Job[];
  notes: string[];
}

const dateMs = (v: unknown): number =>
  typeof v === 'string' ? Date.parse(v) : Number.NaN;

/** Null when the job hasn't got there yet, NaN when it isn't a date-time. */
const whenMs = (v: unknown): number | null => (v === null ? null : dateMs(v));

/** A finished job, or the name of one that isn't finished. */
function toJob(raw: unknown, file: string): Job | string {
  const bad = new AuditInputError(
    `${file}: not a GitHub job list (each job needs name, started_at and completed_at)`,
  );
  if (!isObj(raw) || typeof raw.name !== 'string') throw bad;
  const started = whenMs(raw.started_at);
  const completed = whenMs(raw.completed_at);
  if (Number.isNaN(started) || Number.isNaN(completed)) throw bad;
  if (started === null || completed === null) return raw.name;
  const created = dateMs(raw.created_at);
  return {
    id: raw.id,
    workflow: typeof raw.workflow_name === 'string' ? raw.workflow_name : '',
    name: raw.name,
    attempt: typeof raw.run_attempt === 'number' ? raw.run_attempt : 1,
    createdMs: Number.isNaN(created) ? started : Math.min(created, started),
    startedMs: started,
    completedMs: Math.max(started, completed),
  };
}

/** One page, or the array of pages `gh api --paginate --slurp` writes. */
function pagesOf(raw: unknown, file: string): Obj[] {
  const pages = (Array.isArray(raw) ? raw : [raw]).filter(
    (p) => isObj(p) && Array.isArray(p.jobs),
  ) as Obj[];
  if (pages.length === 0 || (Array.isArray(raw) && pages.length < raw.length))
    throw new AuditInputError(`${file}: not a GitHub job list (no "jobs")`);
  return pages;
}

const totalOf = (page: Obj): number =>
  typeof page.total_count === 'number' ? page.total_count : 0;

function parsed(path: string, file: string): unknown {
  try {
    return readReport(path);
  } catch (e) {
    if (!(e instanceof ReportReadError)) throw e;
    throw new AuditInputError(`${file}: could not be read as JSON`);
  }
}

/** The list at `path`. `file` is what notes and errors call it. */
export function readJobList(path: string, file: string): JobList {
  const pages = pagesOf(parsed(path, file), file);
  const all = pages.flatMap((p) => p.jobs as unknown[]);
  const notes: string[] = [];
  const total = Math.max(...pages.map(totalOf));
  if (total > all.length)
    notes.push(
      `${file} holds ${all.length} of ${total} jobs, so its times are too low. Download every page.`,
    );
  // A skipped job ran on no machine, so it has no time to report.
  const read = all
    .filter((j) => !(isObj(j) && j.conclusion === 'skipped'))
    .map((j) => toJob(j, file));
  const unfinished = read.filter((j) => typeof j === 'string');
  if (unfinished.length > 0)
    notes.push(`${file}: ${unfinished.join(', ')} left out, not finished.`);
  return { jobs: read.filter((j) => typeof j !== 'string'), notes };
}

/** The same job in two lists counts once. A job with no id is kept. */
export function uniqueJobs(jobs: readonly Job[]): Job[] {
  const seen = new Set<unknown>();
  return jobs.filter((j) => {
    if (j.id === undefined) return true;
    if (seen.has(j.id)) return false;
    seen.add(j.id);
    return true;
  });
}

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

/**
 * The jobs a results folder could belong to, by name or by workflow and name.
 * Case and punctuation don't count: a folder name can't hold every character.
 * Attempts of one job are one job, and the last one stands for them.
 */
export function jobsNamed(jobs: readonly Job[], folder: string): Job[] {
  const want = slug(folder);
  const named = jobs.filter(
    (j) => slug(j.name) === want || slug(`${j.workflow} ${j.name}`) === want,
  );
  const byJob = groupBy(named, (j) => JSON.stringify([j.workflow, j.name]));
  return [...byJob.values()].map((attempts) => attempts.at(-1)!);
}
