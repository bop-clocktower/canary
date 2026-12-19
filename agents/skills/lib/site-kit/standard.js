// standard -- what a project can report, and what this one does (#1151, S13).
//
// One pure function, so <canary-reporting> and the picker's table cannot
// disagree about a project. It counts; it never grades: no percentage, no
// total across items (ADR 0036). The keys are the contract's `standardItem`
// enum, held equal by a test.

import { logicalRuns, registerUnread, suiteRows } from './model.js';

/** Each item's label, and what is lost (or how to add it) while it is missing. */
const ITEMS = {
  suites: [
    'Declared suites',
    'A suite that never reported cannot be noticed. List `suites` in canary-site.config.json.',
  ],
  level: ['Level', 'Add `level` to the reporter.'],
  features: [
    'Features',
    'Add a `featureMap`, or `feature` annotations, to the reporter.',
  ],
  collected: ['Full test list', 'Tests that did not run cannot be counted.'],
  descriptions: ['Descriptions', 'Add `description` annotations to the tests.'],
  quarantine: ['Quarantine list', 'Skipped tests are not tracked.'],
  measures: [
    'Quality measures',
    'Run `canary ci-ready --json` and pass its report.',
  ],
};

export const STANDARD_ITEMS = Object.keys(ITEMS);

/** {state, detail}: `have` of `of` things say it; nothing to count is nothing said. */
function counted(have, of, noun) {
  if (!have) return { state: 'not-reported', detail: null };
  return {
    state: have < of ? 'partly-reported' : 'reported',
    detail: `${have} of ${of} ${noun}`,
  };
}

const yes = (detail) => ({ state: 'reported', detail });
const no = { state: 'not-reported', detail: null };

/** Tests of the latest runs for which `says` holds, out of every test run. */
function perTest(latest, says) {
  const have = latest.flatMap((r) => r.results ?? []).filter(says).length;
  // A run carried without results still ran tests, and said nothing of them.
  const of = latest.reduce((n, r) => n + r.totals.total, 0);
  return counted(have, of, 'tests');
}

const FOUND = {
  suites: ({ doc }) =>
    doc.suites?.length ? yes(`${doc.suites.length} declared`) : no,
  level: ({ doc, suites }) => {
    const declared = new Map(
      (doc.suites ?? []).map((s) => [
        `${s.scope.id}/${s.scope.env}/${s.suite}`,
        s.level,
      ]),
    );
    const has = ({ scope, suite, latest }) =>
      latest?.level ?? declared.get(`${scope.id}/${scope.env}/${suite}`);
    return counted(suites.filter(has).length, suites.length, 'suites');
  },
  features: ({ latest }) => perTest(latest, (t) => t.features !== undefined),
  collected: ({ latest }) =>
    counted(latest.filter((r) => r.collected).length, latest.length, 'suites'),
  descriptions: ({ latest }) => perTest(latest, (t) => Boolean(t.description)),
  quarantine: ({ doc }) =>
    registerUnread(doc) === null || doc.register.length > 0
      ? yes(`${doc.register.length} listed`)
      : no,
  measures: ({ doc }) => {
    const all = doc.assessments.filter((a) => a.source !== 'canary.katana');
    const have = all.filter((a) => a.status !== 'not-assessed').length;
    return have ? yes(`${have} of ${all.length} assessed`) : no;
  },
};

/**
 * Every standard item in order, judged from each suite's latest run:
 * `{item, label, state, detail, why}`. `state` is `reported`,
 * `partly-reported`, `not-reported` or `not-applicable`; `why` is what is
 * missing, or the declared reason. Data beats a declaration: an item that is
 * there is reported even when the project says it does not apply.
 */
export function standardItems(doc) {
  const bySuite = logicalRuns(doc.runs);
  const suites = [...suiteRows(doc, bySuite)].map(([key, s]) => ({
    ...s,
    latest: bySuite.get(key)?.[0],
  }));
  const facts = {
    doc,
    suites,
    latest: suites.flatMap((s) => (s.latest ? [s.latest] : [])),
  };
  const excused = new Map(
    (doc.not_applicable ?? []).map((n) => [n.item, n.reason]),
  );
  return STANDARD_ITEMS.map((item) => {
    const [label, missing] = ITEMS[item];
    const { state, detail } = FOUND[item](facts);
    const base = { item, label, detail };
    if (state === 'not-reported' && excused.has(item))
      return { ...base, state: 'not-applicable', why: excused.get(item) };
    return { ...base, state, why: state === 'reported' ? null : missing };
  });
}
