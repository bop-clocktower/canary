// standard -- what a project can report, and what this one does (#1151, S13).
//
// One pure function, so <canary-reporting> and the picker's table cannot
// disagree about a project. It counts; it never grades: no percentage, no
// total across items (ADR 0036). The keys are the contract's `standardItem`
// enum, held equal by a test.

import { isRegisterMarker, registerUnread } from './model.js';
import { suitesOf } from './suites.js';

/** @import { SiteFeed, StandardItem, TestResult } from '../contracts/records.d.mts' */
/** @import { Finding, LogicalRun, StandardRow, SuiteRow } from '../site-kit.types.d.mts' */
/** @typedef {{ doc: SiteFeed, suites: SuiteRow[], latest: LogicalRun[] }} Facts */

export const STATE_TEXT = {
  reported: 'Reported',
  'partly-reported': 'Partly reported',
  'not-reported': 'Not reported',
  'not-applicable': 'Does not apply',
};

/**
 * Each item's label, and what is lost (or how to add it) while it is missing.
 * @type {Record<StandardItem, string[]>}
 */
const ITEMS = {
  suites: [
    'Declared suites',
    'A suite that never reported cannot be noticed. List suites in canary-site.config.json.',
  ],
  level: ['Level', 'Add level to the reporter.'],
  features: [
    'Features',
    'Add a featureMap, or feature annotations, to the reporter.',
  ],
  collected: [
    'Full test list',
    'A test that never ran cannot be noticed. The ingest reporter sends the list unless it is turned off: remove --no-collected, or set CANARY_INGEST_COLLECTED to 1.',
  ],
  descriptions: ['Descriptions', 'Add description annotations to the tests.'],
  quarantine: [
    'Quarantine list',
    'Skipped and removed tests are not tracked. Run canary-katana to record them, and give its ledger to canary-starling with --ledger.',
  ],
  measures: [
    'Quality measures',
    'Run canary ci-ready --json and pass its report.',
  ],
};

export const STANDARD_ITEMS = /** @type {StandardItem[]} */ (
  Object.keys(ITEMS)
);

const NO_RUN = 'No suite has reported a run.';

/**
 * "1 suite <one>." or "3 suites <many>.", or null for none.
 * @param {number} n
 * @param {string} one
 * @param {string} many
 */
const suitesThat = (n, one, many) =>
  n ? `${n} suite${n === 1 ? ` ${one}` : `s ${many}`}.` : null;

/**
 * @param {string} detail
 * @returns {Finding}
 */
const yes = (detail) => ({ state: 'reported', detail, why: null });

/**
 * `have` of `of` things say it. `notes` are reasons other than the reporter;
 * `advice` is how to fix the reporter, given only when something that ran is
 * silent. A part of a suite is never all of it, so any note caps the state.
 * @param {{ have: number, of: number, noun: string, advice: string | null, notes: string[] }} found
 * @returns {Finding}
 */
function counted({ have, of, noun, advice, notes }) {
  const why = [advice, ...notes].filter(Boolean).join(' ') || null;
  if (!have) return { state: 'not-reported', detail: null, why };
  return {
    state: have < of || notes.length ? 'partly-reported' : 'reported',
    detail: `${have} of ${of} ${noun}`,
    why,
  };
}

/** @param {LogicalRun[]} latest */
const partial = (latest) =>
  suitesThat(
    latest.filter((r) => r.incomplete).length,
    'is missing parts',
    'are missing parts',
  );

/**
 * Suites whose latest run `says` so; a declared suite that never ran cannot.
 * @param {Facts} facts
 * @param {(s: SuiteRow) => unknown} says
 * @param {string} missing
 * @param {Array<string | null>} [notes]
 * @returns {Finding}
 */
function perSuite({ suites, latest }, says, missing, notes = []) {
  if (latest.length === 0)
    return { state: 'not-reported', detail: null, why: NO_RUN };
  const silent = suitesThat(
    suites.filter((s) => !s.latest && !says(s)).length,
    'has never reported',
    'have never reported',
  );
  return counted({
    have: suites.filter(says).length,
    of: suites.length,
    noun: 'suites',
    advice: suites.some((s) => s.latest && !says(s)) ? missing : null,
    notes: /** @type {string[]} */ ([silent, ...notes].filter(Boolean)),
  });
}

/**
 * Tests of the latest runs for which `says` holds, out of every test run.
 * @param {Facts} facts
 * @param {(t: TestResult) => boolean} says
 * @param {string} missing
 * @returns {Finding}
 */
function perTest({ latest }, says, missing) {
  if (latest.length === 0)
    return { state: 'not-reported', detail: null, why: NO_RUN };
  const have = latest.flatMap((r) => r.carried).filter(says).length;
  // A run carried without results still ran tests, and said nothing of them.
  const of = latest.reduce((n, r) => n + r.totals.total, 0);
  return counted({
    have,
    of,
    noun: 'tests',
    advice: have < of || have === 0 ? missing : null,
    notes: /** @type {string[]} */ ([partial(latest)].filter(Boolean)),
  });
}

/**
 * Each item's state from the facts; `missing` is its advice from ITEMS.
 * @type {Record<StandardItem, (facts: Facts, missing: string) => Finding>}
 */
const FOUND = {
  suites: ({ doc }, missing) =>
    doc.suites?.length
      ? yes(`${doc.suites.length} declared`)
      : { state: 'not-reported', detail: null, why: missing },
  level: (facts, missing) => perSuite(facts, (s) => s.level, missing),
  features: (facts, missing) =>
    perTest(facts, (t) => t.features !== undefined, missing),
  collected: (facts, missing) =>
    perSuite(
      facts,
      (s) => s.latest?.collected && !s.latest.incomplete,
      missing,
      [partial(facts.latest)],
    ),
  descriptions: (facts, missing) =>
    perTest(facts, (t) => Boolean(t.description), missing),
  quarantine: ({ doc }, missing) =>
    registerUnread(doc) === null || doc.register.length > 0
      ? yes(`${doc.register.length} listed`)
      : { state: 'not-reported', detail: null, why: missing },
  measures: ({ doc }, missing) => {
    const all = doc.assessments.filter((a) => !isRegisterMarker(a));
    const have = all.filter((a) => a.status !== 'not-assessed').length;
    return have
      ? yes(`${have} of ${all.length} assessed`)
      : { state: 'not-reported', detail: null, why: missing };
  },
};

/**
 * Every standard item in order, judged from each suite's latest run:
 * `{item, label, state, detail, why}`. `state` is `reported`,
 * `partly-reported`, `not-reported` or `not-applicable`; `why` is what is
 * missing, or the declared reason. Data beats a declaration: an item that is
 * there is reported even when the project says it does not apply.
 *
 * A feed is one project. Two projects in one feed are judged together; give
 * each its own feed to tell them apart.
 * @param {SiteFeed} doc
 * @returns {StandardRow[]}
 */
export function standardItems(doc) {
  const suites = suitesOf(doc);
  const latest = suites.flatMap((s) => (s.latest ? [s.latest] : []));
  const excused = new Map(
    (doc.not_applicable ?? []).map((n) => [n.item, n.reason]),
  );
  return STANDARD_ITEMS.map((item) => {
    const [label, missing] = ITEMS[item];
    const found = FOUND[item]({ doc, suites, latest }, missing);
    if (found.state === 'not-reported' && excused.has(item))
      return {
        item,
        label,
        detail: null,
        state: 'not-applicable',
        why: /** @type {string} */ (excused.get(item)),
      };
    return { item, label, ...found };
  });
}

/** @param {Pick<StandardRow, 'state'>} item */
export const isGap = ({ state }) =>
  state === 'not-reported' || state === 'partly-reported';

/**
 * The items a page must admit to: not reported, or only in part.
 * @param {SiteFeed} doc
 */
export const gapsOf = (doc) => standardItems(doc).filter(isGap);
