// suites -- each suite, its latest run, and whether that run counts (#1151).
//
// The panels that count tests by feature or tag ask `countable`, and the
// attention list and the picker ask `notCounted`. So a suite that is dark,
// cancelled or missing parts is left out of every number and named, never left
// out of one and folded into the next (S5). Old green is not current green.

import {
  DARK_AFTER_DAYS,
  ago,
  isDark,
  logicalRuns,
  rateProblem,
  scopeLabel,
  suiteKey,
  timeProblem,
} from './model.js';

/** @import { DeclaredSuite, RunStatus, Scope, SiteFeed, TestRef, TestResult, TestStatus } from '../contracts/records.d.mts' */
/** @import { CountableSuite, LogicalRun, ReportedSuite, StateText, SuiteRow, SuiteState, TimeProblem } from '../site-kit.types.d.mts' */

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
      text: `no run in ${DARK_AFTER_DAYS} days`,
    };
  // A run missing shards measured part of the suite: never "passing" (#1200).
  if (latest.incomplete)
    return {
      state: 'incomplete',
      text: `only ${latest.shards.reported} of ${latest.shards.total} parts reported`,
    };
  const state = BY_STATUS[latest.status];
  return { state, text: state };
}

/**
 * stateOf, except that a run which counted no tests (all skipped, or none) is
 * grey and says so: its `passed` status proves nothing (#2084). A failure in
 * its test list is still a failure, so that run is left to `hasFailed`.
 * @param {LogicalRun | undefined} latest
 * @param {number} now
 * @returns {StateText}
 */
export function provenState(latest, now) {
  const found = stateOf(latest, now);
  const why =
    found.state === 'passing' && !hasFailed({ latest }, found.state)
      ? rateProblem(/** @type {LogicalRun} */ (latest))
      : null;
  return why ? { state: 'dark', text: why } : found;
}

/** @type {TestStatus[]} */
const BROKE = ['failed', 'timed_out'];

/** @param {Pick<TestResult, 'status'>} test */
export const broke = (test) => BROKE.includes(test.status);

/**
 * How many tests failed. The contract does not hold the counts to the test
 * list, so a listed failure counts even when the totals miss it.
 * @param {LogicalRun} run
 */
export const failedOf = ({ totals, carried }) =>
  Math.max(totals.failed + totals.timed_out, carried.filter(broke).length);

/**
 * True when the test list has failures the totals do not count. The counts are
 * then wrong, so no pass rate may be made from them.
 * @param {LogicalRun} run
 */
export const undercounted = (run) =>
  failedOf(run) > run.totals.failed + run.totals.timed_out;

/**
 * The contract lets a run say `passed` over failed tests; that still counts.
 * @param {Pick<SuiteRow, 'latest'>} suite
 * @param {SuiteState} state
 */
export const hasFailed = ({ latest }, state) =>
  state === 'failing' ||
  (state === 'passing' && failedOf(/** @type {LogicalRun} */ (latest)) > 0);

/**
 * One suite's row: its level, and runs newest first.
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
    level: latest?.level ?? declared?.level ?? null,
    runs,
    latest,
  };
}

/**
 * Every suite: declared ones first, then any that reported undeclared, as
 * `{scope, suite, level, runs, latest}`. `level` is the run's, else the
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
    return `${text}, last run ${ago(/** @type {LogicalRun} */ (s.latest).finished, now)}`;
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
  const prefix = prefixOf(doc);
  return {
    suites: /** @type {CountableSuite[]} */ (
      judged.filter((j) => !j.why).map((j) => j.s)
    ),
    left: left.length
      ? `Not counted: ${left.map((j) => `${prefix(j.s.scope)}${j.s.suite} (${j.why})`).join(', ')}.`
      : null,
  };
}

/**
 * A test as the register names it.
 * @param {Scope} scope
 * @param {TestRef} test
 */
export const registerKey = (scope, { file, title }) =>
  [scope.id, scope.env, file, title].join('\u0000');

/**
 * Tests in the register. The register does not name a suite, so neither does
 * the key.
 * @param {SiteFeed} doc
 */
export const quarantinedOf = (doc) =>
  new Set(doc.register.map((r) => registerKey(r.scope, r)));

/**
 * The failed tests a suite's latest run lists, less the quarantined ones: a
 * quarantine is never read as a failure.
 * @param {SuiteRow} s
 * @param {Set<string>} quarantined
 */
export const brokenIn = ({ scope, latest }, quarantined) =>
  (latest?.results ?? []).filter(
    (t) => broke(t) && !quarantined.has(registerKey(scope, t)),
  );

/**
 * The scope as a prefix, only when the feed has more than one to tell apart.
 * @param {SiteFeed} doc
 * @returns {(scope: Scope) => string}
 */
export function prefixOf(doc) {
  const scopes = new Set(
    [...suitesOf(doc), ...doc.flaky, ...doc.register, ...doc.assessments].map(
      (x) => scopeLabel(x.scope),
    ),
  );
  return (scope) => (scopes.size > 1 ? `${scopeLabel(scope)} · ` : '');
}
