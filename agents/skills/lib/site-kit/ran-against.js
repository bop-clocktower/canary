// ran-against -- what a run's results ran against (ADR 0057). No DOM here:
// canary-starling reads it too, when it drops an older run's test list.
//
// The kit is copied verbatim into a built site, so it cannot import the
// engine's rule (ts/src/core/ran-against.ts). A test holds the lists equal.

/** @import { RunRecord, TestResult, TestStatus } from '../contracts/records.d.mts' */

/** The weaker of a run's label and its test's wins. */
export const STRONGEST_FIRST = ['live', 'fake-backend', 'mocked'];
/** Nobody said, or what they said is not one of the three. */
export const UNKNOWN = 'unknown';
const ORDER = [...STRONGEST_FIRST, UNKNOWN];

/** @type {TestStatus[]} */
const DID_NOT_RUN = ['skipped', 'interrupted'];

/** @param {Pick<TestResult, 'status'>} test */
export const didRun = (test) => !DID_NOT_RUN.includes(test.status);

/**
 * @param {string | null | undefined} run
 * @param {string | null | undefined} own null = the test's label was not valid
 */
function labelOf(run, own) {
  const said = [run, own].filter((v) => v !== undefined && v !== null);
  if (own === null || said.length === 0) return UNKNOWN;
  const ranks = said.map((v) => STRONGEST_FIRST.indexOf(String(v)));
  return ranks.includes(-1) ? UNKNOWN : STRONGEST_FIRST[Math.max(...ranks)];
}

/**
 * Labels without repeats, strongest first and unknown last.
 * @param {string[]} labels
 */
export const inOrder = (labels) => ORDER.filter((l) => labels.includes(l));

/**
 * Every label the tests that ran have; the run's own when none is listed.
 * @param {RunRecord} record
 */
export function labelsOf({ run, results }) {
  const ran = (results ?? []).filter(didRun);
  return ran.length
    ? inOrder(ran.map((t) => labelOf(run.ran_against, t.ran_against)))
    : [labelOf(run.ran_against, undefined)];
}
