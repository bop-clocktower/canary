// suite-row -- one suite: its recent runs, its latest result and what that ran
// against; open it for the failed tests and every run (#1151, criteria 9, 10).

import { el } from '../panel.js';
import { latestFacts, underState } from '../run-words.js';
import { failures } from './suite-failures.js';
import { runsTable, strip } from './suite-runs.js';

/** @import { JudgedSuite, ReportedSuite } from '../../site-kit.types.d.mts' */
/** @import { Facts } from '../suite-facts.js' */

/**
 * The line that is always shown; the whole of it opens the row.
 * @param {JudgedSuite & ReportedSuite} s
 * @param {Node} who
 * @param {Node} state
 * @param {number} now
 */
function summary(s, who, state, now) {
  const { target, age, runs } = latestFacts(s, now);
  return el(
    'summary',
    { class: 'suite' },
    who,
    strip(s.runs),
    el('span', { class: 'counts' }, state, el('small', {}, underState(s))),
    el('span', { class: 'against' }, target, el('small', {}, age)),
    el('span', { class: 'more' }, runs),
  );
}

/**
 * A failing suite is open already.
 * @param {JudgedSuite} s
 * @param {Facts} facts
 */
export function suiteRow(s, facts) {
  const name = facts.prefix(s.scope) + s.suite;
  const who = el(
    'span',
    { class: 'who' },
    el('strong', { class: 'name' }, name),
    s.level ? el('span', { class: 'muted' }, ` ${s.level}`) : null,
  );
  const state = el('span', { class: 'state' }, s.said);
  if (!s.latest)
    return el(
      'li',
      { 'data-state': s.state },
      el(
        'div',
        { class: 'suite' },
        who,
        el('span', { class: 'counts' }, state),
      ),
    );
  const ran = /** @type {JudgedSuite & ReportedSuite} */ (s);
  return el(
    'li',
    { 'data-state': s.state },
    el(
      'details',
      s.state === 'failing' ? { open: '' } : {},
      summary(ran, who, state, facts.now),
      el(
        'div',
        { class: 'opened' },
        ...failures(ran, facts),
        ...runsTable(name, s.runs),
      ),
    ),
  );
}
