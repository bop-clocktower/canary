// attention -- what needs a person, most serious first (#1151, S6).
//
// A list of reasons, each naming its source. No score, and no verdict: the
// same reasoning as ADR 0036. One rule per source, in the order shown.

import {
  DARK_AFTER_DAYS,
  ago,
  isExpired,
  isRegisterMarker,
  registerUnread,
  suiteKey,
} from './model.js';
import {
  failedOf,
  hasFailed,
  notCounted,
  stateOf,
  suitesOf,
  prefixOf,
} from './suites.js';
import { count, title } from './words.js';

/** @import { Assessment, FlakyTest, SiteFeed } from '../contracts/records.d.mts' */
/** @import { AttentionItem, Found, ReportedSuite, SuiteRow, SuiteState } from '../site-kit.types.d.mts' */

/**
 * One item per suite `when` holds for, said by `say`. Only a suite that has
 * reported has a `latest`; the never-reported rule says nothing of its run.
 * @type {(when: (s: SuiteRow, state: SuiteState) => boolean, say: (s: ReportedSuite, now: number) => string, withRun?: boolean) => (facts: Facts) => Found[]}
 */
const suitesWhen =
  (when, say, withRun = false) =>
  ({ suites, now, prefix }) =>
    /** @type {ReportedSuite[]} */ (
      suites.filter((s) => when(s, stateOf(s.latest, now).state))
    ).map((s) => ({
      text: `${prefix(s.scope)}${s.suite}: ${say(s, now)}`,
      panel: 'canary-suites',
      url: withRun ? s.latest.ciUrl : null,
    }));

/** @type {(...states: SuiteState[]) => (s: SuiteRow, state: SuiteState) => boolean} */
const inState =
  (...states) =>
  (_suite, state) =>
    states.includes(state);

/** @type {(status: Assessment['status']) => (facts: Facts) => Found[]} */
const measures =
  (status) =>
  ({ doc, prefix }) =>
    doc.assessments
      .filter((a) => a.status === status)
      .map((a) => ({
        text: `${prefix(a.scope)}${title(a.metric)} is ${status} (${a.source})`,
        panel: 'canary-pillars',
      }));

/** @param {ReportedSuite} suite */
function failedText({ latest }) {
  const n = failedOf(latest);
  if (!n) return 'latest run failed, with no failing test recorded';
  const of = `${n} of ${count(latest.totals.total, 'test')}`;
  return latest.status === 'failed'
    ? `latest run failed, ${of}`
    : `latest run reported ${latest.status}, but ${of} failed`;
}

/**
 * A partial run can still have failed; that is worth more than its state.
 * @param {ReportedSuite} suite
 * @param {number} now
 */
function partialText({ latest }, now) {
  const n = failedOf(latest);
  const what = `latest run is ${stateOf(latest, now).text}`;
  if (n) return `${what}, ${count(n, 'failed test')} so far`;
  return latest.status === 'failed'
    ? `${what}, and it failed with no failing test recorded`
    : what;
}

/**
 * @param {ReportedSuite} suite
 * @param {number} now
 */
const staleText = ({ latest }, now) =>
  Number.isFinite(latest.finished) && latest.finished <= now
    ? `no run in ${DARK_AFTER_DAYS} days, last run ${ago(latest.finished, now)}`
    : stateOf(latest, now).text;

/** @param {Facts} facts */
const expired = ({ doc, now, prefix }) =>
  doc.register
    .filter((r) => isExpired(r, now))
    .map((r) => ({
      text: `${prefix(r.scope)}${r.title}: quarantine expired on ${r.expires_on}`,
      panel: 'canary-flaky-skipped',
    }));

/**
 * Grouped from the flaky rows, so one whose suite has no run is not lost.
 * @param {Facts} facts
 */
function flaky({ doc, prefix }) {
  /** @type {Map<string, FlakyTest[]>} */
  const groups = new Map();
  for (const f of doc.flaky) {
    const key = suiteKey(f.scope, f.suite);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups.values()].map((rows) => ({
    text: `${prefix(rows[0].scope)}${rows[0].suite}: ${count(rows.length, 'flaky test')}`,
    panel: 'canary-flaky-skipped',
  }));
}

const declaredOnly = () => 'declared, and has never reported';

/**
 * [kind, state for its color, rule], most serious first.
 * @type {Array<[string, string, (facts: Facts) => Found[]]>}
 */
const RULES = [
  ['failed', 'failing', suitesWhen(hasFailed, failedText, true)],
  ['critical', 'critical', measures('critical')],
  [
    'never-reported',
    'dark',
    suitesWhen(inState('never-reported'), declaredOnly),
  ],
  ['dark', 'dark', suitesWhen(inState('dark', 'undated', 'future'), staleText)],
  [
    'partial',
    'incomplete',
    suitesWhen(inState('cancelled', 'incomplete'), partialText, true),
  ],
  ['expired', 'degraded', expired],
  ['degraded', 'degraded', measures('degraded')],
  ['flaky', 'degraded', flaky],
];

/** @typedef {{ doc: SiteFeed, now: number, suites: SuiteRow[], prefix: ReturnType<typeof prefixOf> }} Facts */

/**
 * Suites whose latest run does not count, naming any that is not an item.
 * @param {SuiteRow[]} suites
 * @param {number} now
 * @param {ReturnType<typeof prefixOf>} prefix
 */
function uncounted(suites, now, prefix) {
  const left = suites.filter((s) => notCounted(s, now) !== null);
  if (left.length === 0) return [];
  if (left.length === suites.length)
    return [
      'No suite has a current run, so this page cannot say that nothing is wrong.',
    ];
  const unlisted = left
    .filter((s) => inState('passing')(s, stateOf(s.latest, now).state))
    .map((s) => `${prefix(s.scope)}${s.suite}: ${notCounted(s, now)}.`);
  return [
    `${left.length} of ${count(suites.length, 'suite')} ${left.length === 1 ? 'has' : 'have'} no run that counts.`,
    ...unlisted,
  ];
}

/**
 * Which of the rules above had nothing to read.
 * @param {SiteFeed} doc
 */
function unread(doc) {
  const asked = doc.assessments.filter((a) => !isRegisterMarker(a));
  const silent = asked.filter((a) => a.status === 'not-assessed').length;
  return [
    doc.suites?.length
      ? null
      : 'No expected suites are declared, so one that never reported cannot be noticed.',
    doc.runs.some((r) => r.results !== null)
      ? null
      : 'No run carries per-test results, so flakiness was not measured.',
    asked.length ? null : 'No quality measures are in the feed.',
    silent
      ? `${count(silent, 'measure was', 'measures were')} not assessed.`
      : null,
    registerUnread(doc) && doc.register.length === 0
      ? 'No quarantine ledger was read.'
      : null,
  ].filter((note) => note !== null);
}

/**
 * `{items, measured, notes}`: every item as `{kind, state, text, panel, url}`
 * in order, how many suites have a run that counts, and what is unproven.
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {{ items: AttentionItem[], measured: number, notes: string[] }}
 */
export function attentionOf(doc, now) {
  const suites = suitesOf(doc);
  const prefix = prefixOf(doc);
  const items = RULES.flatMap(([kind, state, rule]) =>
    rule({ doc, now, suites, prefix }).map((item) => ({
      kind,
      state,
      url: null,
      ...item,
    })),
  );
  const measured = suites.filter((s) => notCounted(s, now) === null).length;
  // With no suite at all, nothing was measured either.
  const notes = suites.length
    ? uncounted(suites, now, prefix)
    : [
        'No suite is in the feed, so this page cannot say that nothing is wrong.',
      ];
  return { items, measured, notes: [...notes, ...unread(doc)] };
}
