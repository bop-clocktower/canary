// model -- the pure rules every site-kit panel shares (#1151 phase 3).
//
// No DOM here: panel.js renders, this file decides. The rules that make a
// number honest live in one place, tested without a browser: null is not 0
// (D4), a pass rate never rounds up to 100%, a suite with no recent run is
// dark (D15), and a sharded run counts once.
//
// The kit is copied verbatim into a built site, so it cannot import the
// node-side skill scripts. The shard rule below mirrors canary-starling's
// runs.mjs logicalId (#1148) on purpose.

import { inOrder, labelsOf } from './ran-against.js';

/** @import { Assessment, RegisterEntry, RunRecord, RunStatus, Scope, SiteFeed, Totals } from '../contracts/records.d.mts' */
/** @import { LogicalRun, TimeProblem } from '../site-kit.types.d.mts' */

/** D15: a suite with no run inside this many days is dark. Defined once. */
export const DARK_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

/** What a panel renders for a value it could not measure (D4). */
export const ABSENT = '—';

/** @param {Scope} scope */
export const scopeLabel = (scope) => `${scope.id}/${scope.env}`;
/**
 * @param {Scope} scope
 * @param {string} suite
 */
export const suiteKey = (scope, suite) =>
  `${scope.id}\u0000${scope.env}\u0000${suite}`;

/** @param {RunRecord} r */
const logicalId = (r) =>
  r.run.shard ? r.run.id.replace(/-s\d+of\d+$/, '') : r.run.id;

/** @type {Array<keyof Totals>} */
const COUNTS = [
  'passed',
  'failed',
  'flaky',
  'skipped',
  'timed_out',
  'interrupted',
  'total',
];

/**
 * @param {RunStatus[]} statuses
 * @returns {RunStatus}
 */
function worst(statuses) {
  if (statuses.includes('failed')) return 'failed';
  if (statuses.includes('cancelled')) return 'cancelled';
  return 'passed';
}

/**
 * {reported, total} for a sharded run, else null. A re-run of only the failed
 * shard, or a shard that never uploaded, leaves fewer distinct indices than
 * `shard.total`: such a run measured part of the suite (#1200).
 * @param {RunRecord[]} records
 */
function shardsOf(records) {
  const shard = records[0].run.shard;
  if (!shard) return null;
  const reported = new Set(records.map((r) => r.run.shard?.index)).size;
  return { reported, total: shard.total };
}

/**
 * The CI page worth opening: a failed shard's, else a cancelled one's, else any.
 * @param {RunRecord[]} records
 */
function ciUrlOf(records) {
  const linked = records.filter((r) => r.run.ci_url);
  const worstOf = worst(linked.map((r) => r.run.status));
  return linked.find((r) => r.run.status === worstOf)?.run.ci_url ?? null;
}

/**
 * @param {RunRecord[]} records
 * @returns {LogicalRun}
 */
function merge(records) {
  const lists = records.map((r) => r.results);
  const shards = shardsOf(records);
  return /** @type {LogicalRun} */ ({
    // The feed's own run records this logical run was merged from.
    records,
    scope: records[0].scope,
    suite: records[0].run.suite,
    id: logicalId(records[0]),
    // NaN when any shard's finish is not a real date (it passes the pattern).
    finished: Math.max(...records.map((r) => Date.parse(r.run.finished_at))),
    status: worst(records.map((r) => r.run.status)),
    shards,
    incomplete: shards !== null && shards.reported < shards.total,
    totals: Object.fromEntries(
      COUNTS.map((k) => [k, records.reduce((n, r) => n + r.totals[k], 0)]),
    ),
    // One shard without results makes the run's list unknown, not shorter.
    results: lists.includes(null) ? null : lists.flat(),
    // What the shards that do carry results say, for counting who reports what.
    carried: lists.filter((l) => l !== null).flat(),
    ciUrl: ciUrlOf(records),
    level: records.find((r) => r.run.level)?.run.level ?? null,
    ranAgainst: inOrder(records.flatMap(labelsOf)),
    // True when every shard in the feed sent its test list. A run that is
    // `incomplete` lacks whole shards, so check that too.
    collected: records.every((r) => Array.isArray(r.collected)),
  });
}

/**
 * Feed runs as logical runs (the shards of one run are one), keyed by
 * suiteKey, each suite newest first.
 * @param {RunRecord[]} runs
 * @returns {Map<string, LogicalRun[]>}
 */
export function logicalRuns(runs) {
  /** @type {Map<string, Map<string, RunRecord[]>>} */
  const bySuite = new Map();
  for (const r of runs) {
    const key = suiteKey(r.scope, r.run.suite);
    /** @type {Map<string, RunRecord[]>} */
    const ofSuite = bySuite.get(key) ?? new Map();
    const id = logicalId(r);
    ofSuite.set(id, [...(ofSuite.get(id) ?? []), r]);
    bySuite.set(key, ofSuite);
  }
  /** @type {Map<string, LogicalRun[]>} */
  const out = new Map();
  for (const [key, ofSuite] of bySuite) {
    const merged = [...ofSuite.values()].map(merge);
    // An undated run sorts last: NaN would otherwise sort first and pose as
    // the suite's latest run.
    const when = (/** @type {LogicalRun} */ r) =>
      Number.isFinite(r.finished) ? r.finished : -Infinity;
    out.set(
      key,
      merged.sort((a, b) => when(b) - when(a)),
    );
  }
  return out;
}

/**
 * A recovered flake is a pass (its run is `passed`). Skipped and interrupted
 * tests did not run, so neither is counted for or against the rate.
 * @param {Totals} t
 */
export const passCounts = (t) => ({
  numerator: t.passed + t.flaky,
  denominator: t.total - t.skipped - t.interrupted,
});

/**
 * Why a logical run has no pass rate, or null. Every panel that prints a
 * run's count or rate asks this first, so none prints "0/0" or "40/40" over a
 * run that measured nothing or measured part of the suite (#1200).
 * @param {LogicalRun} run
 */
export function rateProblem(run) {
  if (run.incomplete)
    return `${run.shards.reported} of ${run.shards.total} parts reported`;
  if (!(passCounts(run.totals).denominator > 0)) return 'no tests counted';
  return null;
}

/**
 * Rounded DOWN to one decimal from integers: 996/1000 is 99.6% and 999/1000
 * is never 100%. An empty denominator is ABSENT, never 0%.
 * @param {number} numerator
 * @param {number} denominator
 */
export function percent(numerator, denominator) {
  if (!(denominator > 0)) return ABSENT;
  return `${(Math.floor((numerator * 1000) / denominator) / 10).toFixed(1)}%`;
}

/**
 * An assessment value in its unit; a ratio rounds down like percent().
 * @param {Assessment['value']} value
 * @param {string | null} [unit]
 */
export function formatMeasure(value, unit) {
  // The schema allows a boolean measurement; it is a value, not an absence.
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value === null || !Number.isFinite(value)) return ABSENT;
  // The epsilon absorbs float error (0.57 * 1000 = 569.9999999999999, off by
  // ~1e-13), and is small enough that 1 - 1e-13 still rounds down to 99.9%.
  if (unit === 'ratio')
    return `${(Math.floor(value * 1000 + 1e-11) / 10).toFixed(1)}%`;
  if (unit === 'ms') return `${Math.round(value)} ms`;
  return String(value);
}

/** A finish time this far ahead of the reader's clock is not trusted. */
const FUTURE_SKEW_MS = DAY_MS;

/**
 * Why a finish time cannot be read as "recent", or null: `undated` (not a real
 * date) or `future` (more than a day ahead: clock skew).
 * @param {number} finishedMs
 * @param {number} now
 * @returns {TimeProblem | null}
 */
export function timeProblem(finishedMs, now) {
  if (!Number.isFinite(finishedMs)) return 'undated';
  if (finishedMs - now > FUTURE_SKEW_MS) return 'future';
  return null;
}

/**
 * An undated run is dark: it is no evidence of a recent run.
 * @param {number} finishedMs
 * @param {number} now
 */
export const isDark = (finishedMs, now) =>
  !Number.isFinite(finishedMs) || now - finishedMs > DARK_AFTER_DAYS * DAY_MS;

/**
 * "14h ago" / "3d ago"; a time this page cannot age is ABSENT.
 * @param {number} finishedMs
 * @param {number} now
 */
export function ago(finishedMs, now) {
  if (timeProblem(finishedMs, now)) return ABSENT;
  // Inside the skew allowance, but still ahead: say so, not "just now".
  if (finishedMs - now > 60_000) return 'ahead of this clock';
  const hours = Math.floor((now - finishedMs) / 3_600_000);
  if (hours < 1) return 'just now';
  return hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/**
 * Why the katana register was not read, or null (#1199). `register: []` is
 * ambiguous on its own; canary-starling marks a dark ledger with a
 * not-assessed `canary.katana` / `register` assessment, so an empty register
 * WITHOUT that marker was read and is genuinely empty.
 * @param {Pick<SiteFeed, 'assessments'>} doc
 */
export function registerUnread(doc) {
  return doc.assessments.find(isRegisterMarker)?.reason ?? null;
}

/**
 * The marker above: a note about the register, not a quality measure.
 * @param {Assessment} a
 */
export const isRegisterMarker = (a) =>
  a.source === 'canary.katana' &&
  a.metric === 'register' &&
  a.status === 'not-assessed';

/**
 * A quarantine is past its day once that day has ended in UTC.
 * @param {Pick<RegisterEntry, 'expires_on'>} row
 * @param {number} now
 */
export const isExpired = (row, now) =>
  Boolean(row.expires_on) &&
  now >= Date.parse(/** @type {string} */ (row.expires_on)) + DAY_MS;

/**
 * @param {string} isoTime
 * @param {number} now
 */
export const ageDays = (isoTime, now) =>
  Math.floor((now - Date.parse(isoTime)) / DAY_MS);
