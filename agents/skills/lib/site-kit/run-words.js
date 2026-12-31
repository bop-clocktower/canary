// run-words -- one run, and one suite's latest run, in words (#1151). No DOM
// here: the Suites panel draws what this says.
//
// A run that counted no tests, or is missing parts, has no rate: "—", never 0%
// or 40/40 (#1200).

import { ABSENT, ago, passCounts, percent, rateProblem } from './model.js';
import { failedOf, undercounted } from './suites.js';
import { against, count, num } from './words.js';

/** @import { JudgedSuite, LogicalRun, ReportedSuite } from '../site-kit.types.d.mts' */

/** @type {Record<string, { said: string, state: string }>} */
export const RUN = {
  passed: { said: 'Passed', state: 'passing' },
  failed: { said: 'Failed', state: 'failing' },
  cancelled: { said: 'Cancelled', state: 'cancelled' },
  incomplete: { said: 'Unfinished', state: 'incomplete' },
};

/**
 * The contract lets a run say `passed` over failed tests; that still counts,
 * and so does a failure in the parts that did report.
 * @param {LogicalRun} r
 */
export function resultOf(r) {
  if (r.status === 'failed' || failedOf(r) > 0) return 'failed';
  return r.incomplete ? 'incomplete' : r.status;
}

/**
 * "38 passed", "36 of 38 passed", or why the run has no count to give.
 * @param {LogicalRun} run
 */
function tested(run) {
  if (undercounted(run))
    return `${count(failedOf(run), 'failed test')} listed, but not in the totals`;
  const why = rateProblem(run);
  if (why) return why;
  const { numerator, denominator } = passCounts(run.totals);
  return numerator === denominator
    ? `${num(numerator)} passed`
    : `${num(numerator)} of ${num(denominator)} passed`;
}

/** @param {LogicalRun} run */
const notRun = ({ totals }) =>
  [
    totals.skipped ? `, ${num(totals.skipped)} skipped` : '',
    totals.interrupted ? `, ${num(totals.interrupted)} interrupted` : '',
  ].join('');

/**
 * One run as the runs table shows it. `at` is null when it has no real date.
 * @param {LogicalRun} r
 */
export function runFacts(r) {
  const { numerator, denominator } = passCounts(r.totals);
  return {
    ...RUN[resultOf(r)],
    at: Number.isFinite(r.finished) ? new Date(r.finished).toISOString() : null,
    tests: tested(r) + notRun(r),
    rate:
      rateProblem(r) || undercounted(r)
        ? ABSENT
        : percent(numerator, denominator),
    target: against(r.ranAgainst),
  };
}

/**
 * How many of the newest runs failed one after another.
 * @param {LogicalRun[]} runs
 */
function streak(runs) {
  const end = runs.findIndex((r) => resultOf(r) !== 'failed');
  return end === -1 ? runs.length : end;
}

/**
 * The line under a suite's state, which has already said "Passed" or how many
 * parts reported.
 * @param {JudgedSuite & ReportedSuite} s
 */
export function underState(s) {
  const { numerator, denominator } = passCounts(s.latest.totals);
  const failed = streak(s.runs);
  const what =
    s.state === 'passing' &&
    numerator === denominator &&
    !undercounted(s.latest)
      ? count(numerator, 'test')
      : tested(s.latest);
  const parts = [
    // The state is this sentence already.
    s.said.toLowerCase().includes(what) ? '' : what,
    failed > 1 ? `${failed} failed runs in a row` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') + notRun(s.latest) : '';
}

/**
 * What a suite's latest run ran against, its age, and how many runs there are.
 * @param {ReportedSuite} s
 * @param {number} now
 */
export function latestFacts({ latest, runs }, now) {
  const target = against(latest.ranAgainst);
  return {
    target: target === 'unknown' ? 'Target unknown' : `Against ${target}`,
    age: ago(latest.finished, now),
    runs: count(runs.length, 'run'),
  };
}
