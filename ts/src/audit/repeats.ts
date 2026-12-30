/**
 * The same test run by more than one job of one CI run. Retries stay inside
 * one job, so adding up each job first leaves them out. The shards of one
 * split are one run of the suite, and two browsers are two tests.
 */
import { folderName, jobNamer } from './times.js';
import { groupBy, sum, type CiRun, type Label, type TestRow } from './types.js';

export interface RepeatedTest {
  file: string;
  title: string;
  browser: string | null;
  extraRuns: number;
  extraMs: number;
}

/** Tests repeated by the same jobs. */
export interface RepeatGroup {
  jobs: string[];
  labels: Label[];
  ciRuns: number;
  extraMs: number;
  tests: RepeatedTest[];
}

export interface Repeats {
  same: RepeatGroup[];
  otherLabel: RepeatGroup[];
}

/** One test in one job. */
interface Seen {
  job: string;
  row: TestRow;
}

/** One full run of a test: one job, or the shards of one split. */
interface Unit {
  jobs: string[];
  label: Label;
  split: string | null;
  shards: Set<number>;
  ms: number;
}

/** One repeat of one test in one CI run. */
interface Found {
  ciRun: string;
  row: TestRow;
  jobs: string[];
  labels: Label[];
  extraRuns: number;
  extraMs: number;
}

const testKey = (r: TestRow): string =>
  JSON.stringify([r.file, r.title, r.browser]);

/** A job's rows, with a test's several files or attempts added up. */
const seenInJob = (job: string, rows: readonly TestRow[]): Seen[] =>
  [...groupBy(rows, testKey).values()].map((same) => ({
    job,
    row: { ...same[0]!, ms: sum(same.map((r) => r.ms)) },
  }));

function takesShard(u: Unit, row: TestRow): boolean {
  return (
    row.shard !== null &&
    u.split === row.shard.split &&
    u.label === row.label &&
    !u.shards.has(row.shard.index)
  );
}

function unitsOf(seen: readonly Seen[]): Unit[] {
  const units: Unit[] = [];
  for (const { job, row } of seen) {
    const { shard, label } = row;
    let unit = units.find((u) => takesShard(u, row));
    if (unit === undefined) {
      const split = shard?.split ?? null;
      unit = { jobs: [], label, split, shards: new Set(), ms: 0 };
      units.push(unit);
    }
    unit.jobs.push(job);
    unit.ms += row.ms;
    if (shard !== null) unit.shards.add(shard.index);
  }
  return units;
}

/** One run was needed, and the longest is taken as that one. */
function repeatOf(
  ciRun: string,
  row: TestRow,
  units: readonly Unit[],
): Found[] {
  if (units.length < 2) return [];
  const ms = units.map((u) => u.ms);
  return [
    {
      ciRun,
      row,
      jobs: [...new Set(units.flatMap((u) => u.jobs))].sort(),
      labels: [...new Set(units.map((u) => u.label))].sort(),
      extraRuns: units.length - 1,
      extraMs: sum(ms) - Math.max(...ms),
    },
  ];
}

const byCost = (a: { extraMs: number }, b: { extraMs: number }): number =>
  b.extraMs - a.extraMs;

function testOf(found: readonly Found[]): RepeatedTest {
  const { file, title, browser } = found[0]!.row;
  return {
    file,
    title,
    browser,
    extraRuns: sum(found.map((f) => f.extraRuns)),
    extraMs: sum(found.map((f) => f.extraMs)),
  };
}

/** Grouped by the jobs that repeat them, the costliest first. */
function grouped(found: readonly Found[]): RepeatGroup[] {
  const groups = groupBy(found, (f) => JSON.stringify([f.jobs, f.labels]));
  return [...groups.values()]
    .map((of) => ({
      jobs: of[0]!.jobs,
      labels: of[0]!.labels,
      ciRuns: new Set(of.map((f) => f.ciRun)).size,
      extraMs: sum(of.map((f) => f.extraMs)),
      tests: [...groupBy(of, (f) => testKey(f.row)).values()]
        .map(testOf)
        .sort(byCost),
    }))
    .sort(byCost);
}

const longest = (units: readonly Unit[]): Unit =>
  units.reduce((a, b) => (b.ms > a.ms ? b : a));

/**
 * Same label: a repeat. Another label can prove something different, so the
 * longest run per label is compared apart, and no time is counted twice.
 */
export function findRepeats(runs: readonly CiRun[]): Repeats {
  const same: Found[] = [];
  const otherLabel: Found[] = [];
  const nameOf = jobNamer(runs);
  for (const run of runs) {
    const jobs = groupBy(run.results, (r) => folderName(r, nameOf));
    const seen = [...jobs].flatMap(([job, folders]) =>
      seenInJob(
        job,
        folders.flatMap((f) => f.rows),
      ),
    );
    for (const one of groupBy(seen, (s) => testKey(s.row)).values()) {
      const row = one[0]!.row;
      const labels = [...groupBy(unitsOf(one), (u) => u.label).values()];
      same.push(...labels.flatMap((units) => repeatOf(run.name, row, units)));
      otherLabel.push(...repeatOf(run.name, row, labels.map(longest)));
    }
  }
  return { same: grouped(same), otherLabel: grouped(otherLabel) };
}
