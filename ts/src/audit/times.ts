/** Wait time, machine time and test time, per CI run and per job. */
import {
  groupBy,
  sum,
  type CiRun,
  type Job,
  type JobResults,
  type Label,
  type TestRow,
} from './types.js';

export interface JobTime {
  job: string;
  waitMs: number | null;
  machineMs: number | null;
  /** Null when the job has no results folder. */
  testMs: number | null;
}

export interface LabelTime {
  label: Label;
  tests: number;
  ms: number;
}

/** The middle value, so one odd run doesn't move it. Null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const listed = (run: CiRun): Job[] => run.jobs ?? [];
const machineOf = (j: Job): number => j.completedMs - j.startedMs;
const testMsOf = (rows: readonly TestRow[]): number =>
  sum(rows.map((r) => r.ms));

/** A re-run starts when someone clicks, so its run has no honest wait. */
export const wasRerun = (run: CiRun): boolean =>
  listed(run).some((j) => j.attempt > 1);

const waitOf = (jobs: readonly Job[]): number =>
  Math.max(...jobs.map((j) => j.completedMs)) -
  Math.min(...jobs.map((j) => j.createdMs));

/** From the first job asked for to the last one done, one per CI run. */
export const waits = (runs: readonly CiRun[]): number[] =>
  runs
    .filter((r) => listed(r).length > 0 && !wasRerun(r))
    .map((r) => waitOf(listed(r)));

/** Every job's time added up, one per CI run. */
export const machines = (runs: readonly CiRun[]): number[] =>
  runs
    .filter((r) => listed(r).length > 0)
    .map((r) => sum(listed(r).map(machineOf)));

/** Every test's time added up, one per CI run that has results. */
export const testTimes = (runs: readonly CiRun[]): number[] =>
  runs
    .filter((r) => r.results.some((j) => j.rows.length > 0))
    .map((r) => sum(r.results.map((j) => testMsOf(j.rows))));

type NameOf = (j: Job) => string;

/** A job's name, with its workflow in front when two workflows share it. */
export function jobNamer(runs: readonly CiRun[]): NameOf {
  const shared = new Set(
    [...groupBy(runs.flatMap(listed), (j) => j.name)]
      .filter(([, jobs]) => new Set(jobs.map((j) => j.workflow)).size > 1)
      .map(([name]) => name),
  );
  return (j) =>
    shared.has(j.name)
      ? `${j.workflow || 'unnamed workflow'} / ${j.name}`
      : j.name;
}

/** What the report calls a results folder: its job, or itself. */
export const folderName = (r: JobResults, nameOf: NameOf): string =>
  r.job === null ? r.folder : nameOf(r.job);

/** One CI run's jobs. Attempts of one job, and its folders, are added up. */
function jobTimesIn(run: CiRun, nameOf: NameOf): JobTime[] {
  const jobs = groupBy(listed(run), nameOf);
  const folders = groupBy(run.results, (r) => folderName(r, nameOf));
  const names = new Set([...jobs.keys(), ...folders.keys()]);
  return [...names].map((job) => {
    const attempts = jobs.get(job);
    const rows = folders.get(job)?.flatMap((r) => r.rows);
    return {
      job,
      waitMs: attempts === undefined || wasRerun(run) ? null : waitOf(attempts),
      machineMs: attempts === undefined ? null : sum(attempts.map(machineOf)),
      testMs: rows === undefined ? null : testMsOf(rows),
    };
  });
}

/** Each job's usual (median) times, the most machine time first. */
export function jobTimes(runs: readonly CiRun[]): JobTime[] {
  const nameOf = jobNamer(runs);
  const all = runs.flatMap((r) => jobTimesIn(r, nameOf));
  const usual = (of: JobTime[], key: 'waitMs' | 'machineMs' | 'testMs') =>
    median(of.map((t) => t[key]).filter((v) => v !== null));
  return [...groupBy(all, (t) => t.job)]
    .map(([job, of]) => ({
      job,
      waitMs: usual(of, 'waitMs'),
      machineMs: usual(of, 'machineMs'),
      testMs: usual(of, 'testMs'),
    }))
    .sort((a, b) => (b.machineMs ?? -1) - (a.machineMs ?? -1));
}

const unknownLast = (l: LabelTime): number => (l.label === 'unknown' ? 1 : 0);

/** Test time by "ran against" label over every run, unknown its own row. */
export const labelTimes = (runs: readonly CiRun[]): LabelTime[] =>
  [
    ...groupBy(
      runs.flatMap((r) => r.results.flatMap((j) => j.rows)),
      (r) => r.label,
    ),
  ]
    .map(([label, of]) => ({ label, tests: of.length, ms: testMsOf(of) }))
    .sort((a, b) => unknownLast(a) - unknownLast(b) || b.ms - a.ms);
