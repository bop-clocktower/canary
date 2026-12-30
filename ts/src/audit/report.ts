/** `canary.audit/1`: everything the audit reports, as data. */
import { change, type Change } from './compare.js';
import { findRepeats, type RepeatGroup } from './repeats.js';
import {
  jobTimes,
  labelTimes,
  machines,
  median,
  testTimes,
  waits,
  wasRerun,
  type JobTime,
  type LabelTime,
} from './times.js';
import { sum, type CiRun, type RunSet } from './types.js';

const AUDIT_SCHEMA = 'canary.audit/1';

/** What no input can show, printed on every report. */
const HIDDEN_WORK =
  "Canary can't see work hidden inside a step, such as an app built twice by one script.";

export interface Comparison {
  runs: { before: number; now: number };
  wait: Change;
  machine: Change;
  test: Change;
  /** The time repeats took. */
  repeats: Change;
}

export interface Audit {
  schema: typeof AUDIT_SCHEMA;
  /** Tests that ran, over every CI run read. */
  checked: number;
  ciRuns: number;
  /** The usual (median) CI run. Null: nothing said it. */
  time: {
    waitMs: number | null;
    machineMs: number | null;
    testMs: number | null;
  };
  jobs: JobTime[];
  /** Null when no result was read: not measured, which isn't "none". */
  repeats: RepeatGroup[] | null;
  repeatsWithOtherLabel: RepeatGroup[] | null;
  testTimeByLabel: LabelTime[] | null;
  compare: Comparison | null;
  notes: string[];
}

export const testsRan = (set: RunSet): number =>
  sum(set.runs.flatMap((r) => r.results.map((j) => j.rows.length)));

/** What the job lists leave open. */
function jobListNotes(runs: readonly CiRun[]): string[] {
  const without = runs.filter((r) => r.jobs === null).length;
  const notes: string[] = [];
  if (without > 0 && without === runs.length)
    notes.push('No job list (jobs.json), so this is test time only.');
  else if (without > 0)
    notes.push(
      `No job list in ${without} of ${runs.length} CI runs. Wait and machine time leave them out.`,
    );
  const rerun = runs.filter(wasRerun).map((r) => r.name);
  if (rerun.length > 0)
    notes.push(
      `Wait time leaves out CI runs with a re-run job: ${rerun.join(', ')}.`,
    );
  return notes;
}

const unnamedBrowser = (groups: readonly RepeatGroup[]): boolean =>
  groups.some((g) => g.tests.some((t) => t.browser === null));

function notesOf(set: RunSet, repeats: readonly RepeatGroup[]): string[] {
  const notes = [...jobListNotes(set.runs), ...set.notes];
  if (repeats.length > 0)
    notes.push(
      'Two packages with the same file path and test name read as one test.',
    );
  if (unnamedBrowser(repeats))
    notes.push(
      "Some reports don't name the browser, so the same test in two browsers may be listed as a repeat.",
    );
  return [...notes, HIDDEN_WORK];
}

/** The time repeats took, one per CI run that has results. */
const repeatTimes = (runs: readonly CiRun[]): number[] =>
  runs
    .filter((r) => r.results.some((j) => j.rows.length > 0))
    .map((r) => sum(findRepeats([r]).same.map((g) => g.extraMs)));

const compared = (before: RunSet, now: RunSet): Comparison => ({
  runs: { before: before.runs.length, now: now.runs.length },
  wait: change(waits(before.runs), waits(now.runs)),
  machine: change(machines(before.runs), machines(now.runs)),
  test: change(testTimes(before.runs), testTimes(now.runs)),
  repeats: change(repeatTimes(before.runs), repeatTimes(now.runs)),
});

const beforeNotes = (before: RunSet): string[] =>
  [...jobListNotes(before.runs), ...before.notes].map((n) => `Before: ${n}`);

export function buildAudit(set: RunSet, before: RunSet | null): Audit {
  const { runs } = set;
  const checked = testsRan(set);
  const found = findRepeats(runs);
  const measured = checked > 0;
  return {
    schema: AUDIT_SCHEMA,
    checked,
    ciRuns: runs.length,
    time: {
      waitMs: median(waits(runs)),
      machineMs: median(machines(runs)),
      testMs: median(testTimes(runs)),
    },
    jobs: jobTimes(runs),
    repeats: measured ? found.same : null,
    repeatsWithOtherLabel: measured ? found.otherLabel : null,
    testTimeByLabel: measured ? labelTimes(runs) : null,
    compare: before === null ? null : compared(before, set),
    notes: [
      ...notesOf(set, found.same),
      ...(before === null ? [] : beforeNotes(before)),
    ],
  };
}
