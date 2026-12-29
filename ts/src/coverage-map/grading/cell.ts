/**
 * One cell's state (wildcat D3; ADR 0056): coverage, not health. A rule
 * table, first match wins: excluded; na; covered (a result ran inside the
 * window; a failure is a marker); waived; manual without a catalog adapter
 * (unknown, never gap: criterion 15); unknown when a result source could
 * not be read; stale; skipped; unknown for test files with no result read
 * (Decision 3); gap. Counts are test files (Decision 2).
 */
import type { Unreadable } from '../ci/workflows.js';
import type { Outcome, ResultRow, SourceRead } from '../results/rows.js';
import { applies, type Depth } from '../types.js';
import type { CellInput, GradedCell, StaticLevel, Tally } from './types.js';

type Hit = Pick<GradedCell, 'state' | 'source' | 'marker' | 'waiver'>;
type Rule = (c: CellInput) => Hit | null;

const DAY_MS = 86_400_000;
const NO_ADAPTER = 'no catalog adapter';
export const RAN: ReadonlySet<Outcome> = new Set<Outcome>([
  'pass',
  'fail',
  'blocked',
]);
const GAP: Hit = { state: 'gap' };

/** Results that ran before this time are not fresh. */
export const cutoffOf = (nowMs: number, days: number): number =>
  nowMs - days * DAY_MS;

/**
 * Count `files` against the window [cutoffMs, nowMs]. A result dated after
 * `nowMs` (a `--now` in the past) had not run yet, so it is ignored.
 */
export function tally(
  files: readonly string[],
  rows: ReadonlyMap<string, readonly ResultRow[]>,
  cutoffMs: number,
  nowMs: number,
): Tally {
  const t: Tally = {
    tests: files.length,
    fresh: 0,
    failing: 0,
    blocked: 0,
    ran: 0,
    skippedOnly: 0,
    lastRun: null,
  };
  const byNow = (r: ResultRow): boolean => (msOf(r) ?? nowMs) <= nowMs;
  for (const f of files)
    addFile(t, (rows.get(f) ?? []).filter(byNow), cutoffMs);
  return t;
}

function addFile(t: Tally, rows: readonly ResultRow[], cutoffMs: number): void {
  const ran = rows.filter((r) => RAN.has(r.outcome));
  if (ran.length === 0) {
    if (rows.length > 0) t.skippedOnly += 1;
    return;
  }
  t.ran += 1;
  const last = latest(ran);
  t.lastRun = later(t.lastRun, last.ms);
  if (last.ms === null || last.ms < cutoffMs) return;
  t.fresh += 1;
  if (last.outcome === 'fail') t.failing += 1;
  if (last.outcome === 'blocked') t.blocked += 1;
}

/** The newest run's verdict for one file: failed if any of its rows failed. */
export function latest(ran: readonly ResultRow[]): {
  ms: number | null;
  outcome: Outcome;
} {
  const ms = ran.map(msOf).reduce<number | null>(later, null);
  const newest = ran.filter((r) => msOf(r) === ms);
  const has = (o: Outcome): boolean => newest.some((r) => r.outcome === o);
  return {
    ms,
    outcome: has('fail') ? 'fail' : has('blocked') ? 'blocked' : 'pass',
  };
}

export function msOf(r: ResultRow): number | null {
  const ms = r.at === null ? NaN : Date.parse(r.at);
  return Number.isNaN(ms) ? null : ms;
}

function later(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  return b === null ? a : Math.max(a, b);
}

/** The static level (D5): wired when a read CI job runs any of the files. */
export function staticOf(
  files: readonly string[],
  depth: Depth,
  wired: ReadonlyMap<string, string>,
  unreadableCi: readonly Unreadable[],
): { level: StaticLevel; source: string | null } {
  if (files.length === 0) return { level: 'none', source: null };
  const job = files.map((f) => wired.get(f)).find((j) => j !== undefined);
  if (job !== undefined) return { level: 'wired', source: job };
  // `manual` is not part of the PR gate, so unread CI cannot lower it.
  if (depth === 'manual' || unreadableCi.length === 0)
    return { level: 'files', source: null };
  return {
    level: 'unknown',
    source: `CI not read: ${unreadableCi.map((u) => u.file).join(', ')}`,
  };
}

const covered = (c: CellInput): Hit =>
  c.tally.failing === 0
    ? { state: 'covered' }
    : {
        state: 'covered',
        marker: c.depth === 'perf' ? 'slo-breach' : 'failure',
      };

const unreadSource = (sources: CellInput['unreadable']): string =>
  `results not read: ${sources.map(named).join('; ')}`;

const named = (s: SourceRead): string =>
  `${s.path} (${s.error ?? 'unreadable'})`;

/** Test files whose results a source that could not be read may hold. */
const unreadHere = (c: CellInput): boolean =>
  c.tally.tests > 0 && c.unreadable.length > 0;

/** A waived cell still names a source it could not read (criterion 6). */
function waived(c: CellInput): Hit | null {
  if (c.waiver === null) return null;
  const { reason, issue } = c.waiver;
  const source = unreadHere(c) ? { source: unreadSource(c.unreadable) } : {};
  return { state: 'waived', waiver: { reason, issue }, ...source };
}

const RULES: readonly Rule[] = [
  (c) => (c.excluded ? { state: 'excluded' } : null),
  (c) => (applies(c.depth, c.ui) ? null : { state: 'na' }),
  (c) => (c.depth !== 'manual' && c.tally.fresh > 0 ? covered(c) : null),
  waived,
  (c) =>
    c.depth === 'manual' ? { state: 'unknown', source: NO_ADAPTER } : null,
  (c) =>
    unreadHere(c)
      ? { state: 'unknown', source: unreadSource(c.unreadable) }
      : null,
  (c) => (c.tally.ran > 0 ? { state: 'stale' } : null),
  (c) => (c.tally.skippedOnly > 0 ? { state: 'skipped' } : null),
  (c) =>
    c.tally.tests > 0
      ? {
          state: 'unknown',
          source: `no result read for its ${c.tally.tests} test file(s)`,
        }
      : null,
];

export function gradeCell(c: CellInput): GradedCell {
  const hit =
    RULES.reduce<Hit | null>((found, rule) => found ?? rule(c), null) ?? GAP;
  const { tests, fresh, failing, blocked, lastRun } = c.tally;
  return {
    ...hit,
    static: c.staticLevel,
    tests,
    fresh,
    failing,
    blocked,
    ...(lastRun === null
      ? {}
      : { lastRun: new Date(lastRun).toISOString().slice(0, 10) }),
    ...(c.staticSource === null ? {} : { staticSource: c.staticSource }),
  };
}
