// standard -- what a project can report, and what this one does (#1151, S13).
//
// One pure function, so <canary-reporting> and the picker's table cannot
// disagree about a project. It counts; it never grades: no percentage, no
// total across items (ADR 0036). The keys are the contract's `standardItem`
// enum, held equal by a test.

import { logicalRuns, registerUnread, suiteKey, suiteRows } from './model.js';

/** Each item's label, and what is lost (or how to add it) while it is missing. */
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
  collected: ['Full test list', 'Tests that did not run cannot be counted.'],
  descriptions: ['Descriptions', 'Add description annotations to the tests.'],
  quarantine: ['Quarantine list', 'Skipped tests are not tracked.'],
  measures: [
    'Quality measures',
    'Run canary ci-ready --json and pass its report.',
  ],
};

export const STANDARD_ITEMS = Object.keys(ITEMS);

const NO_RUN = 'No suite has reported a run.';

/** "1 suite <one>." or "3 suites <many>.", or null for none. */
const suitesThat = (n, one, many) =>
  n ? `${n} suite${n === 1 ? ` ${one}` : `s ${many}`}.` : null;

const yes = (detail) => ({ state: 'reported', detail, why: null });

/**
 * `have` of `of` things say it. `notes` are reasons other than the reporter;
 * `advice` is how to fix the reporter, given only when something that ran is
 * silent. A part of a suite is never all of it, so any note caps the state.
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

const partial = (latest) =>
  suitesThat(
    latest.filter((r) => r.incomplete).length,
    'is missing shards',
    'are missing shards',
  );

/** Suites whose latest run `says` so; a declared suite that never ran cannot. */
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
    notes: [silent, ...notes].filter(Boolean),
  });
}

/** Tests of the latest runs for which `says` holds, out of every test run. */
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
    notes: [partial(latest)].filter(Boolean),
  });
}

/** Each item's state from the facts; `missing` is its advice from ITEMS. */
const FOUND = {
  suites: ({ doc }, missing) =>
    doc.suites?.length
      ? yes(`${doc.suites.length} declared`)
      : { state: 'not-reported', detail: null, why: missing },
  level: (facts, missing) =>
    perSuite(facts, (s) => s.latest?.level ?? s.level, missing),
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
    const all = doc.assessments.filter((a) => a.source !== 'canary.katana');
    const have = all.filter((a) => a.status !== 'not-assessed').length;
    return have
      ? yes(`${have} of ${all.length} assessed`)
      : { state: 'not-reported', detail: null, why: missing };
  },
};

/** Every suite with its declared level and latest run, if it has either. */
function suitesWith(doc) {
  const bySuite = logicalRuns(doc.runs);
  const declared = new Map(
    (doc.suites ?? []).map((s) => [suiteKey(s.scope, s.suite), s.level]),
  );
  return [...suiteRows(doc, bySuite).keys()].map((key) => ({
    level: declared.get(key),
    latest: bySuite.get(key)?.[0],
  }));
}

/**
 * Every standard item in order, judged from each suite's latest run:
 * `{item, label, state, detail, why}`. `state` is `reported`,
 * `partly-reported`, `not-reported` or `not-applicable`; `why` is what is
 * missing, or the declared reason. Data beats a declaration: an item that is
 * there is reported even when the project says it does not apply.
 *
 * A feed is one project. Two projects in one feed are judged together; give
 * each its own feed to tell them apart.
 */
export function standardItems(doc) {
  const suites = suitesWith(doc);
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
        why: excused.get(item),
      };
    return { item, label, ...found };
  });
}
