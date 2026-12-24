// suites -- each suite, its latest run, and whether that run counts (#1151).
//
// The panels that count tests by feature or tag ask `countable`, and summary
// and attention ask `notCounted`, so a suite that is dark, cancelled or missing
// shards is left out of all of them and named, rather than left out of one
// number and folded into the next (S5). Old green is not current green.

import {
  ABSENT,
  DARK_AFTER_DAYS,
  ago,
  isDark,
  logicalRuns,
  rateProblem,
  scopeLabel,
  suiteKey,
  timeProblem,
} from './model.js';

/** @import { DeclaredSuite, RunStatus, Scope, SiteFeed, TestRef } from '../contracts/records.d.mts' */
/** @import { CountableSuite, LogicalRun, ReportedSuite, StateText, SuiteRow, SuiteState, Tile, TimeProblem } from '../site-kit.types.d.mts' */

/** @type {Record<RunStatus, SuiteState>} */
const BY_STATUS = {
  passed: 'passing',
  failed: 'failing',
  cancelled: 'cancelled',
};

/** @type {Record<TimeProblem, string>} */
const TIME_STATES = {
  undated: 'no real finish time on its latest run',
  future: 'latest run is dated in the future (clock skew)',
};

/**
 * {state, text} of a suite from its latest run; dark wins over any status.
 * @param {LogicalRun | undefined} latest
 * @param {number} now
 * @returns {StateText}
 */
export function stateOf(latest, now) {
  if (!latest) return { state: 'never-reported', text: 'never reported' };
  const problem = timeProblem(latest.finished, now);
  if (problem) return { state: problem, text: TIME_STATES[problem] };
  if (isDark(latest.finished, now))
    return {
      state: 'dark',
      text: `dark: no run in ${DARK_AFTER_DAYS} days`,
    };
  // A run missing shards measured part of the suite: never "passing" (#1200).
  if (latest.incomplete)
    return {
      state: 'incomplete',
      text: `incomplete: ${latest.shards.reported} of ${latest.shards.total} shards reported`,
    };
  const state = BY_STATUS[latest.status];
  return { state, text: state };
}

/**
 * stateOf, except that a run which counted no tests (all skipped, or none) is
 * grey and says so: its `passed` status proves nothing (#2084).
 * @param {LogicalRun | undefined} latest
 * @param {number} now
 * @returns {StateText}
 */
export function provenState(latest, now) {
  const found = stateOf(latest, now);
  const why =
    found.state === 'passing'
      ? rateProblem(/** @type {LogicalRun} */ (latest))
      : null;
  return why ? { state: 'dark', text: why } : found;
}

/** @param {LogicalRun} run */
export const failedOf = (run) => run.totals.failed + run.totals.timed_out;

/**
 * The contract lets a run say `passed` over failed tests; that still counts.
 * @param {Pick<SuiteRow, 'latest'>} suite
 * @param {SuiteState} state
 */
export const hasFailed = ({ latest }, state) =>
  state === 'failing' ||
  (state === 'passing' && failedOf(/** @type {LogicalRun} */ (latest)) > 0);

/**
 * One suite's row: its name, level, and runs newest first.
 * @param {Scope} scope
 * @param {string} suite
 * @param {DeclaredSuite | null} declared
 * @param {LogicalRun[]} [runs]
 * @returns {SuiteRow}
 */
function rowOf(scope, suite, declared, runs = []) {
  const [latest] = runs;
  return {
    scope,
    suite,
    name: `${scopeLabel(scope)} · ${suite}`,
    level: latest?.level ?? declared?.level ?? null,
    runs,
    latest,
  };
}

/**
 * Every suite: declared ones first, then any that reported undeclared, as
 * `{scope, suite, name, level, runs, latest}`. `level` is the run's, else the
 * declared one, else null (S2).
 * @param {SiteFeed} doc
 */
export function suitesOf(doc) {
  const bySuite = logicalRuns(doc.runs);
  /** @type {Map<string, SuiteRow>} */
  const rows = new Map();
  for (const s of doc.suites ?? []) {
    const key = suiteKey(s.scope, s.suite);
    rows.set(key, rowOf(s.scope, s.suite, s, bySuite.get(key)));
  }
  for (const [key, runs] of bySuite)
    if (!rows.has(key))
      rows.set(key, rowOf(runs[0].scope, runs[0].suite, null, runs));
  return [...rows.values()];
}

/**
 * @param {Scope} scope
 * @param {string} suite
 * @param {TestRef} test
 */
export const testKey = (scope, suite, { file, title }) =>
  [scope.id, scope.env, suite, file, title].join('\u0000');

/**
 * What each test checks, in plain words, from each suite's latest run.
 * @param {SiteFeed} doc
 */
export const descriptionsOf = (doc) =>
  new Map(
    suitesOf(doc).flatMap((s) =>
      (s.latest?.results ?? [])
        .filter((t) => t.description)
        .map((t) => [testKey(s.scope, s.suite, t), t.description]),
    ),
  );

/**
 * Why a suite's latest run says nothing about the suite today, or null. Null
 * means it has a latest run.
 * @param {SuiteRow} s
 * @param {number} now
 */
export function notCounted(s, now) {
  const { state, text } = stateOf(s.latest, now);
  if (state === 'dark')
    return `dark, last run ${ago(/** @type {LogicalRun} */ (s.latest).finished, now)}`;
  if (state !== 'passing' && state !== 'failing') return text;
  return rateProblem(/** @type {LogicalRun} */ (s.latest));
}

/**
 * The suites whose latest run can be counted test by test, and a sentence
 * naming every other one, or null.
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {{ suites: CountableSuite[], left: string | null }}
 */
export function countable(doc, now) {
  // A suite that never reported stops at notCounted, so past `??` there is a
  // latest run.
  const judged = /** @type {ReportedSuite[]} */ (suitesOf(doc)).map((s) => ({
    s,
    why:
      notCounted(s, now) ??
      (s.latest.results === null ? 'no per-test results' : null),
  }));
  const left = judged.filter((j) => j.why);
  return {
    suites: /** @type {CountableSuite[]} */ (
      judged.filter((j) => !j.why).map((j) => j.s)
    ),
    left: left.length
      ? `Not counted: ${left.map((j) => `${j.s.name} (${j.why})`).join(', ')}.`
      : null,
  };
}

/**
 * "n of m suite(s) passing" over the declared suites, or ABSENT with why. The
 * one source for pipeline health's line and <canary-summary>'s tile, so the
 * two can never disagree. With nothing declared (null or []) there is no
 * denominator to count against (D12). Red only when a suite is failing: a
 * dark or never-reported suite, or one whose run counted no tests, is unproven,
 * not failed, so it reads grey.
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {Tile}
 */
export function suitesPassing(doc, now) {
  if (!doc.suites?.length)
    return {
      value: ABSENT,
      why: 'No expected suites are declared, so suites passing has no denominator.',
    };
  const states = suitesOf(doc).map((s) => {
    const { state } = provenState(s.latest, now);
    return hasFailed(s, state) ? 'failing' : state;
  });
  const passing = states.filter((s) => s === 'passing').length;
  const state =
    passing === states.length
      ? 'passing'
      : states.includes('failing')
        ? 'failing'
        : 'dark';
  return { value: `${passing} of ${states.length}`, state };
}
