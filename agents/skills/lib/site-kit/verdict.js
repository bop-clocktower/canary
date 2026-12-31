// verdict -- the one answer a page leads with (#1151). No DOM here: the band on
// a project's page and its card on the picker both draw this, so the front page
// can never look better than the site behind it.
//
// It is counts of suites and tests, never a score or an averaged rate
// (ADR 0036). "Passed" needs every expected suite to have a current run that
// passed; anything less is said as what it is.

import { ago, passCounts, rateProblem } from './model.js';
import { UNKNOWN } from './ran-against.js';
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
  // Dark is also a recent run that counted nothing; the text says which.
  if (state === 'incomplete' || state === 'dark')
    return { ...s, state, said: capital(text) };
  return { ...s, state, said: SAID[state] };
}

/**
 * What failed, and where. Each suite is judged on its own, so one whose only
 * failures are quarantined is never named beside another's broken test.
 * @param {SiteFeed} doc
 * @param {ReportedSuite[]} failing
 * @param {(s: SuiteRow) => string} nameOf
 */
function whatFailed(doc, failing, nameOf) {
  const quarantined = quarantinedOf(doc);
  const judged = failing.map((s) => {
    const broken = brokenIn(s, quarantined);
    const aside = brokenIn(s, new Set()).length - broken.length;
    // From the counts: a list can be missing, or cover only some parts.
    return { s, broken, aside, failed: failedOf(s.latest) - aside };
  });
  const names = (/** @type {typeof judged} */ some) =>
    list(
      some.map((j) => nameOf(j.s)),
      3,
    );
  const blamed = judged.filter((j) => j.failed > 0);
  const parked = judged.filter((j) => j.failed <= 0 && j.aside);
  const silent = judged.filter((j) => j.failed <= 0 && !j.aside);
  const failed = blamed.reduce((n, j) => n + j.failed, 0);
  const [only] = blamed.flatMap((j) => j.broken);
  const what = failed === 1 && only ? `“${only.title}”` : count(failed, 'test');
  return [
    blamed.length ? `${what} failed in ${names(blamed)}.` : '',
    parked.length
      ? `Every failing test in ${names(parked)} is quarantined.`
      : '',
    silent.length
      ? `${names(silent)} failed with no failing test recorded.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * What the tests ran against, when that is less than a live system. A suite
 * that ran live never speaks for one that did not.
 * @param {ReportedSuite[]} current
 * @param {(s: SuiteRow) => string} nameOf
 */
function whatAgainst(current, nameOf) {
  const labels = current.flatMap((s) => s.latest.ranAgainst);
  if (labels.every((l) => l === UNKNOWN))
    return ' None of them says what it ran against.';
  if (!labels.includes('live') && !labels.includes(UNKNOWN))
    return ' None ran against a live system.';
  const named = (/** @type {string[]} */ some) =>
    list(
      current
        .filter((s) => s.latest.ranAgainst.some((l) => some.includes(l)))
        .map(nameOf),
      3,
    );
  const standIn = named(['fake-backend', 'mocked']);
  const unsaid = named([UNKNOWN]);
  return [
    standIn && ` Some tests in ${standIn} did not run against a live system.`,
    unsaid && ` Some tests in ${unsaid} don’t say what they ran against.`,
  ].join('');
}

/**
 * How many tests the answer rests on, how old it is, and what they ran against.
 * @param {ReportedSuite[]} current
 * @param {number} now
 * @param {(s: SuiteRow) => string} nameOf
 */
function whatRan(current, now, nameOf) {
  const sum = (/** @type {(s: ReportedSuite) => number} */ of) =>
    current.reduce((n, s) => n + of(s), 0);
  const ran = sum((s) => passCounts(s.latest.totals).denominator);
  const cut = sum((s) => s.latest.totals.interrupted);
  const when = ago(Math.min(...current.map((s) => s.latest.finished)), now);
  return [
    `${count(ran, 'test')} ran, ${current.length > 1 ? 'the oldest ' : ''}${when}.`,
    cut ? ` ${count(cut, 'test was', 'tests were')} interrupted.` : '',
    whatAgainst(current, nameOf),
  ].join('');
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
    current.length ? whatRan(current, now, nameOf) : null,
    !current.length && !failing.length
      ? 'Nothing here says the tests pass today.'
      : null,
  ];
  return {
    ...answer(suites.length, failing.length, passing.length, declared),
    lines: lines.filter((line) => line !== null),
    unproven: [
      ...(doc.runs.length
        ? left.length
          ? [`No current result from ${list(left.map(nameOf), 3)}.`]
          : []
        : ['No suite has reported a run.']),
      ...(declared ? [] : [UNDECLARED]),
    ],
  };
}
