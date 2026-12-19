// attention -- what needs a person, most serious first (#1151, S6).
//
// A list of reasons, each naming its source. No score, and no verdict: the
// same reasoning as ADR 0036. One rule per source, in the order shown.

import { ago, isExpired, registerUnread } from './model.js';
import { notCounted, stateOf, suitesOf } from './suites.js';

const failedOf = (run) => run.totals.failed + run.totals.timed_out;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One item per suite whose state is in `states`. */
const suitesIn =
  (states, link, say, withRun = false) =>
  ({ suites, now }) =>
    suites
      .filter((s) => states.includes(stateOf(s.latest, now).state))
      .map((s) => ({
        text: `${s.name}: ${say(s, now)}`,
        panel: link,
        url: withRun ? s.latest.ciUrl : null,
      }));

const measures =
  (status) =>
  ({ doc }) =>
    doc.assessments
      .filter((a) => a.status === status)
      .map((a) => ({
        text: `${a.metric} is ${status} (${a.source})`,
        panel: 'canary-pillars',
      }));

function failedText({ latest }) {
  const n = failedOf(latest);
  return n
    ? `latest run failed, ${n} of ${plural(latest.totals.total, 'test')}`
    : 'latest run failed, with no failing test recorded';
}

/** A partial run can still have failed; that is worth more than its state. */
function partialText({ latest }, now) {
  const n = failedOf(latest);
  const what = `latest run is ${stateOf(latest, now).text}`;
  return n ? `${what}, ${plural(n, 'failed test')} so far` : what;
}

const staleText = ({ latest }, now) =>
  Number.isFinite(latest.finished) && latest.finished <= now
    ? `dark, last run ${ago(latest.finished, now)}`
    : stateOf(latest, now).text;

const expired = ({ doc, now }) =>
  doc.register
    .filter((r) => isExpired(r, now))
    .map((r) => ({
      text: `${r.title}: quarantine expired on ${r.expires_on}`,
      panel: 'canary-register',
    }));

const flaky = ({ doc, suites }) =>
  suites.flatMap((s) => {
    const n = doc.flaky.filter(
      (f) =>
        f.suite === s.suite &&
        f.scope.id === s.scope.id &&
        f.scope.env === s.scope.env,
    ).length;
    return n
      ? [
          {
            text: `${s.name}: ${plural(n, 'flaky test')}`,
            panel: 'canary-flaky',
          },
        ]
      : [];
  });

const HEALTH = 'canary-pipeline-health';

/**
 * [kind, state for its color, rule], most serious first.
 * @type {Array<[string, string, (facts: Facts) => Found[]]>}
 */
const RULES = [
  ['failed', 'failing', suitesIn(['failing'], HEALTH, failedText, true)],
  ['critical', 'critical', measures('critical')],
  [
    'never-reported',
    'dark',
    suitesIn(
      ['never-reported'],
      HEALTH,
      () => 'declared, and has never reported',
    ),
  ],
  ['dark', 'dark', suitesIn(['dark', 'undated', 'future'], HEALTH, staleText)],
  [
    'partial',
    'incomplete',
    suitesIn(['cancelled', 'incomplete'], HEALTH, partialText, true),
  ],
  ['expired', 'degraded', expired],
  ['degraded', 'degraded', measures('degraded')],
  ['flaky', 'degraded', flaky],
];

/**
 * @typedef {{doc: any, now: number, suites: any[]}} Facts
 * @typedef {{text: string, panel: string, url?: string | null}} Found
 */

/** What this feed cannot vouch for, so a short list never reads as all clear. */
function unproven(doc, measured, total) {
  const notes = [];
  if (measured === 0)
    notes.push(
      'No suite has a current run, so this page cannot say that nothing is wrong.',
    );
  else if (measured < total)
    notes.push(
      `${total - measured} of ${total} suites have no run that counts.`,
    );
  const silent = doc.assessments.filter(
    (a) => a.status === 'not-assessed' && a.source !== 'canary.katana',
  ).length;
  if (silent) notes.push(`${silent} measure(s) were not assessed.`);
  if (registerUnread(doc)) notes.push('No quarantine ledger was read.');
  return notes;
}

/**
 * `{items, measured, notes}`: every item as `{kind, state, text, panel, url}`
 * in order, how many suites have a run that counts, and what is unproven.
 */
export function attentionOf(doc, now) {
  const suites = suitesOf(doc);
  const items = RULES.flatMap(([kind, state, rule]) =>
    rule({ doc, now, suites }).map((item) => ({
      kind,
      state,
      url: null,
      ...item,
    })),
  );
  const measured = suites.filter((s) => notCounted(s, now) === null).length;
  return { items, measured, notes: unproven(doc, measured, suites.length) };
}
