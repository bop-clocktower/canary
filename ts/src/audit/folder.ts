/**
 * The folder layout: one folder per CI run, one folder per job inside it, and
 * the job lists beside the job folders. A file that isn't used becomes a
 * note, never a silent gap.
 */
import { jobsNamed, readJobList, uniqueJobs } from './jobs.js';
import {
  foldersIn,
  reportsIn,
  reportsUnder,
  rootEntry,
  type Entry,
} from './listing.js';
import { readResults } from './results.js';
import type { CiRun, Job, JobResults, RunSet, TestRow } from './types.js';

const JOB_LIST = /^jobs.*\.json$/;
/** How many file names a note spells out. */
const NAMED = 5;

interface Scan {
  notes: string[];
  /** Files left out, by reason, so 500 coverage files make one note. */
  unused: Map<string, string[]>;
}

function leaveOut(scan: Scan, why: string, file: Entry): void {
  const files = scan.unused.get(why) ?? [];
  files.push(file.shown);
  scan.unused.set(why, files);
}

function rowsOf(scan: Scan, file: Entry): TestRow[] {
  const read = readResults(file.path);
  if (typeof read !== 'string') return read;
  leaveOut(scan, read, file);
  return [];
}

function jobsAt(scan: Scan, file: Entry): Job[] {
  const list = readJobList(file.path, file.shown);
  scan.notes.push(...list.notes);
  return list.jobs;
}

function resultsOf(scan: Scan, dir: Entry, jobs: Job[]): JobResults {
  const found = jobsNamed(jobs, dir.name);
  if (found.length > 1)
    scan.notes.push(
      `${dir.shown} matches more than one job, so it is untimed. Name the folder after the workflow and the job.`,
    );
  return {
    folder: dir.name,
    job: found.length === 1 ? found[0]! : null,
    rows: reportsUnder(dir).flatMap((f) => rowsOf(scan, f)),
  };
}

function ciRunAt(scan: Scan, dir: Entry): CiRun {
  const isList = (f: Entry): boolean => JOB_LIST.test(f.name);
  const files = reportsIn(dir);
  for (const f of files.filter((f) => !isList(f)))
    leaveOut(scan, 'outside a job folder', f);
  const lists = files.filter(isList);
  const jobs = uniqueJobs(lists.flatMap((f) => jobsAt(scan, f)));
  return {
    name: dir.name,
    jobs: lists.length === 0 ? null : jobs,
    results: foldersIn(dir).map((d) => resultsOf(scan, d, jobs)),
  };
}

function unusedNote(why: string, files: readonly string[]): string {
  const more = files.length > NAMED ? ` and ${files.length - NAMED} more` : '';
  return `Not used, ${why}: ${files.slice(0, NAMED).join(', ')}${more}.`;
}

/** Every CI run under `root`, which must be a folder. */
export function readRunSet(root: string): RunSet {
  const scan: Scan = { notes: [], unused: new Map() };
  const top = rootEntry(root);
  for (const f of reportsIn(top)) leaveOut(scan, 'outside a CI run folder', f);
  const runs = foldersIn(top).map((d) => ciRunAt(scan, d));
  const unused = [...scan.unused].map(([why, files]) => unusedNote(why, files));
  return { runs, notes: [...scan.notes, ...unused] };
}
