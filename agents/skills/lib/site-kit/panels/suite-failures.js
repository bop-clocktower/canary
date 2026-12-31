// suite-failures -- the failed tests of a suite's latest run (#1151,
// criterion 10). A quarantined test is counted, never listed as a failure.

import { limited } from '../lists.js';
import { el } from '../panel.js';
import { brokenIn, testKey } from '../suites.js';
import { count } from '../words.js';

/** @import { TestResult } from '../../contracts/records.d.mts' */
/** @import { ReportedSuite } from '../../site-kit.types.d.mts' */

/**
 * @param {ReportedSuite} s
 * @param {TestResult} t
 * @param {import('../suite-facts.js').Facts} facts
 */
function brokenItem(s, t, { about }) {
  const text = about.get(testKey(s.scope, s.suite, t));
  return el(
    'li',
    {},
    el('strong', {}, t.title),
    text ? el('p', { class: 'about' }, text) : null,
    el(
      'p',
      {},
      el('code', {}, t.file),
      t.area ? el('span', { class: 'muted' }, ` in ${t.area}`) : null,
    ),
  );
}

/**
 * The latest run's failed tests, and how many more are quarantined.
 * @param {ReportedSuite} s
 * @param {import('../suite-facts.js').Facts} facts
 */
export function failures(s, facts) {
  const tests = brokenIn(s, facts.quarantined);
  const aside = brokenIn(s, new Set()).length - tests.length;
  return [
    ...(tests.length
      ? limited(
          tests.map((t) => brokenItem(s, t, facts)),
          'failed tests',
          (some) => el('ul', { class: 'broken' }, ...some),
        )
      : []),
    ...(aside
      ? [
          el(
            'p',
            { class: 'note' },
            `${count(aside, 'failing test is', 'failing tests are')} quarantined.`,
          ),
        ]
      : []),
  ];
}
