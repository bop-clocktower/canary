// suite-facts -- every suite judged, and what the Suites panel cannot show
// (#1151). No DOM here.
//
// "Never reported" needs a declared denominator (D12): with none, this says so
// rather than guessing which suites are missing.

import { rateProblem } from './model.js';
import { descriptionsOf, prefixOf, quarantinedOf, suitesOf } from './suites.js';
import { UNDECLARED, judge } from './verdict.js';
import { count, list } from './words.js';

/** @import { SiteFeed } from '../contracts/records.d.mts' */
/** @import { JudgedSuite, LogicalRun } from '../site-kit.types.d.mts' */

/**
 * @typedef {object} Facts
 * @property {number} now
 * @property {ReturnType<typeof prefixOf>} prefix
 * @property {ReturnType<typeof descriptionsOf>} about
 * @property {Set<string>} quarantined
 */

/** @type {Array<[(r: LogicalRun) => unknown, string, string]>} */
const KINDS = [
  [
    (r) => r.incomplete,
    'run is missing parts, so it has no pass rate',
    'runs are missing parts, so they have no pass rate',
  ],
  [
    (r) => !r.incomplete && rateProblem(r),
    'run counted no tests, so it has no pass rate',
    'runs counted no tests, so they have no pass rate',
  ],
  [
    (r) => r.totals.interrupted > 0,
    'run was interrupted; tests that did not finish are left out of its pass rate',
    'runs were interrupted; tests that did not finish are left out of their pass rates',
  ],
  [
    (r) => !Number.isFinite(r.finished),
    'run has no real finish time',
    'runs have no real finish time',
  ],
];

/**
 * One sentence per kind of run whose rate, date or failures could not be shown.
 * @param {JudgedSuite[]} suites
 * @param {Facts} facts
 */
function announce(suites, { prefix }) {
  const runs = suites.flatMap((s) => s.runs);
  const blind = suites
    .filter((s) => s.latest && s.state === 'failing')
    .filter((s) => s.latest?.incomplete || s.latest?.results === null)
    .map((s) => prefix(s.scope) + s.suite);
  return [
    ...KINDS.map(([is, one, many]) => ({
      n: runs.filter(is).length,
      one,
      many,
    }))
      .filter(({ n }) => n)
      .map(({ n, one, many }) => `${count(n, one, many)}.`),
    ...(blind.length
      ? [
          `The latest run of ${list(blind)} did not send every test’s result, so some failed tests may not be listed.`,
        ]
      : []),
  ];
}

/**
 * The suites, failing ones first and otherwise as declared, with the facts
 * their rows share and the sentences for what is not shown.
 * @param {SiteFeed} doc
 * @param {number} now
 */
export function suiteFacts(doc, now) {
  const judged = suitesOf(doc).map((s) => judge(s, now));
  const failing = (/** @type {JudgedSuite} */ s) => s.state === 'failing';
  const facts = {
    now,
    prefix: prefixOf(doc),
    about: descriptionsOf(doc),
    quarantined: quarantinedOf(doc),
  };
  return {
    suites: [...judged.filter(failing), ...judged.filter((s) => !failing(s))],
    facts,
    abstentions: [
      ...(doc.suites?.length ? [] : [UNDECLARED]),
      ...(judged.length
        ? announce(judged, facts)
        : ['No suite has reported a run.']),
    ],
  };
}
