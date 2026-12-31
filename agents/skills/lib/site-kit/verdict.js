// verdict -- the one answer a page leads with (#1151). No DOM here: the band on
// a project's page and its card on the picker both draw this, so the front page
// can never look better than the site behind it.
//
// It is counts of suites and tests, never a score or an averaged rate
// (ADR 0036). "Passed" needs every expected suite to have a current run that
// passed; anything less is said as what it is.

import { DARK_AFTER_DAYS, ago, passCounts, rateProblem } from './model.js';
import { STRONGEST_FIRST, UNKNOWN } from './ran-against.js';
import {
  brokenIn,
  failedOf,
  hasFailed,
  provenState,
  quarantinedOf,
  suitesOf,
  prefixOf,
} from './suites.js';
import { capital, count, list } from './words.js';

/** @import { SiteFeed } from '../contracts/records.d.mts' */
/** @import { JudgedSuite, LogicalRun, ReportedSuite, SuiteRow, Verdict } from '../site-kit.types.d.mts' */

/** @type {Record<string, string>} */
const SAID = {
  passing: 'Passed',
  failing: 'Failed',
  cancelled: 'Cancelled',
  'never-reported': 'Never reported',
  undated: 'No finish time',
  future: 'Dated in the future',
};

/**
 * A run that was cancelled or has parts missing can still have failed, and that
 * is certain.
 * @param {SuiteRow} s
 * @param {string} state
 */
const partFailed = ({ latest }, state) =>
  ['cancelled', 'incomplete'].includes(state) &&
  latest !== undefined &&
  (failedOf(latest) > 0 || latest.status === 'failed');

/**
 * A suite with its state, and that state in words a first-time reader knows.
 * @param {SuiteRow} s
 * @param {number} now
 * @returns {JudgedSuite}
 */
export function judge(s, now) {
  const { state, text } = provenState(s.latest, now);
  if (hasFailed(s, state) || partFailed(s, state))
    return { ...s, state: 'failing', said: SAID.failing };
  if (state === 'incomplete') {
    const { reported, total } = /** @type {LogicalRun} */ (s.latest).shards ?? {
      reported: 0,
      total: 0,
    };
    return { ...s, state, said: `Only ${reported} of ${total} parts reported` };
  }
  if (state === 'dark')
    return {
      ...s,
      state,
      // provenState is also dark for a recent run that counted nothing.
      said: text.startsWith('dark')
        ? `No run in ${DARK_AFTER_DAYS} days`
        : capital(text),
    };
  return { ...s, state, said: SAID[state] };
}

/**
 * What failed, in one sentence. A suite without a test list still has counts.
 * @param {SiteFeed} doc
 * @param {ReportedSuite[]} failing
 * @param {(s: SuiteRow) => string} nameOf
 */
function whatFailed(doc, failing, nameOf) {
  const quarantined = quarantinedOf(doc);
  const names = list(failing.map(nameOf), 3);
  const broken = failing.flatMap((s) => brokenIn(s, quarantined));
  const listed = failing.flatMap((s) => brokenIn(s, new Set())).length;
  const aside = listed - broken.length;
  // From the totals: a list can be missing, or cover only some parts.
  const failed = failing.reduce((n, s) => n + failedOf(s.latest), 0) - aside;
  if (failed === 1 && broken.length === 1)
    return `“${broken[0].title}” failed in ${names}.`;
  if (failed > 0) return `${count(failed, 'test')} failed in ${names}.`;
  return aside
    ? `Every failing test in ${names} is quarantined.`
    : `${names} failed with no failing test recorded.`;
}

/**
 * How many tests the answer rests on, how old it is, and what they ran against.
 * @param {ReportedSuite[]} current
 * @param {number} now
 */
function whatRan(current, now) {
  const ran = current.reduce(
    (n, s) => n + passCounts(s.latest.totals).denominator,
    0,
  );
  const when = ago(Math.min(...current.map((s) => s.latest.finished)), now);
  const labels = [...STRONGEST_FIRST, UNKNOWN].filter((l) =>
    current.some((s) => s.latest.ranAgainst.includes(l)),
  );
  const target = labels.includes('live')
    ? ''
    : labels.includes(UNKNOWN)
      ? labels.length > 1
        ? ' Some of them don’t say what they ran against.'
        : ' None of them says what it ran against.'
      : ' None ran against a live system.';
  return `${count(ran, 'test')} ran, ${current.length > 1 ? 'the oldest ' : ''}${when}.${target}`;
}

/**
 * @param {number} total
 * @param {number} failing
 * @param {number} passing
 * @param {boolean} declared
 * @returns {Pick<Verdict, 'tone' | 'title'>}
 */
function answer(total, failing, passing, declared) {
  if (failing)
    return {
      tone: 'fail',
      title: `${failing} of ${count(total, 'suite')} failed`,
    };
  if (total === 0 || passing === 0)
    return { tone: 'unproven', title: 'No current results' };
  if (passing < total)
    return {
      tone: 'unproven',
      title: `${total - passing} of ${count(total, 'suite')} ${total - passing === 1 ? 'has' : 'have'} no current result`,
    };
  // Without a declared list, a suite that never reported cannot be missed, so
  // "all passed" would claim more than the feed shows (D12).
  if (!declared)
    return {
      tone: 'unproven',
      title: `${count(total, 'reported suite')} passed`,
    };
  return {
    tone: 'pass',
    title: total === 1 ? 'The suite passed' : `All ${total} suites passed`,
  };
}

export const UNDECLARED =
  'No expected suites are declared, so a suite that never reported cannot be shown.';

/**
 * `{tone, title, lines, unproven}`: the answer, what it rests on, and every
 * suite or fact it cannot speak for.
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {Verdict}
 */
export function verdictOf(doc, now) {
  const prefix = prefixOf(doc);
  const nameOf = (/** @type {SuiteRow} */ s) => prefix(s.scope) + s.suite;
  const suites = suitesOf(doc).map((s) => judge(s, now));
  const inState = (/** @type {string} */ state) =>
    /** @type {Array<JudgedSuite & ReportedSuite>} */ (
      suites.filter((s) => s.state === state)
    );
  const failing = inState('failing');
  const passing = inState('passing');
  const left = suites.filter((s) => !['failing', 'passing'].includes(s.state));
  const current = [...passing, ...failing].filter(
    (s) => rateProblem(s.latest) === null,
  );
  const declared = Boolean(doc.suites?.length);
  const lines = [
    failing.length ? whatFailed(doc, failing, nameOf) : null,
    current.length ? whatRan(current, now) : null,
    !current.length && !failing.length
      ? 'Nothing here says the tests pass today.'
      : null,
  ];
  return {
    ...answer(suites.length, failing.length, passing.length, declared),
    lines: lines.filter((line) => line !== null),
    unproven: [
      ...(doc.runs.length ? [] : ['No suite has reported a run.']),
      ...(left.length && current.length
        ? [`No current result from ${list(left.map(nameOf), 3)}.`]
        : []),
      ...(declared ? [] : [UNDECLARED]),
    ],
  };
}
