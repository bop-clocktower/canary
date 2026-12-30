/**
 * The folder layout: one folder per CI run, one folder per job inside it, and
 * the job lists beside the job folders. A file that isn't used becomes a
 * note, never a silent gap.
 */
import { readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

import { readReport, ReportReadError } from '../history/formats/report-file.js';
import { jobsNamed, readJobList, uniqueJobs } from './jobs.js';
import { readResults } from './results.js';
import {
  AuditInputError,
  type CiRun,
  type Job,
  type JobResults,
  type RunSet,
  type TestRow,
} from './types.js';

const JOB_LIST = /^jobs.*\.json$/;
const REPORT = /\.(json|xml)$/i;
/** How many file names a note spells out. */
const NAMED = 5;

interface Scan {
  root: string;
  notes: string[];
  /** Files left out, by reason, so 500 coverage files make one note. */
  unused: Map<string, string[]>;
}

const entriesIn = (dir: string) =>
  readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );
const foldersIn = (dir: string): string[] =>
  entriesIn(dir)
    .filter((e) => e.isDirectory())
    .map((e) => join(dir, e.name));
const reportsIn = (dir: string): string[] =>
  entriesIn(dir)
    .filter((e) => e.isFile() && REPORT.test(e.name))
    .map((e) => join(dir, e.name));
const reportsUnder = (dir: string): string[] => [
  ...reportsIn(dir),
  ...foldersIn(dir).flatMap(reportsUnder),
];

function leaveOut(scan: Scan, why: string, file: string): void {
  const files = scan.unused.get(why) ?? [];
  files.push(relative(scan.root, file));
  scan.unused.set(why, files);
}

function rowsOf(scan: Scan, file: string): TestRow[] {
  try {
    const read = readResults(readReport(file));
    if (typeof read !== 'string') return read;
    leaveOut(scan, read, file);
  } catch (e) {
    if (!(e instanceof ReportReadError)) throw e;
    leaveOut(scan, 'could not be read', file);
  }
  return [];
}

function jobsAt(scan: Scan, file: string): Job[] {
  const name = relative(scan.root, file);
  try {
    const list = readJobList(readReport(file), name);
    scan.notes.push(...list.notes);
    return list.jobs;
  } catch (e) {
    if (!(e instanceof ReportReadError)) throw e;
    throw new AuditInputError(`${name}: could not be read as JSON`);
  }
}

function resultsOf(scan: Scan, dir: string, jobs: Job[]): JobResults {
  const folder = basename(dir);
  const found = jobsNamed(jobs, folder);
  if (found.length > 1)
    scan.notes.push(
      `${relative(scan.root, dir)} matches more than one job, so it is untimed. Name the folder after the workflow and the job.`,
    );
  return {
    folder,
    job: found.length === 1 ? found[0]! : null,
    rows: reportsUnder(dir).flatMap((f) => rowsOf(scan, f)),
  };
}

function ciRunAt(scan: Scan, dir: string): CiRun {
  const isList = (f: string): boolean => JOB_LIST.test(basename(f));
  const files = reportsIn(dir);
  for (const f of files.filter((f) => !isList(f)))
    leaveOut(scan, 'outside a job folder', f);
  const lists = files.filter(isList);
  const jobs = uniqueJobs(lists.flatMap((f) => jobsAt(scan, f)));
  return {
    name: basename(dir),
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
  const scan: Scan = { root, notes: [], unused: new Map() };
  for (const f of reportsIn(root)) leaveOut(scan, 'outside a CI run folder', f);
  const runs = foldersIn(root).map((d) => ciRunAt(scan, d));
  const unused = [...scan.unused].map(([why, files]) => unusedNote(why, files));
  return { runs, notes: [...scan.notes, ...unused] };
}
