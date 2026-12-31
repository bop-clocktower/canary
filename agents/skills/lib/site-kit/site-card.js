// site-card -- one site summed up for the picker (#1151, S9). No DOM here:
// canary-barda trims the feed with this file at build time, and the picker
// reads the trimmed feed back with it in the browser.

import { isRegisterMarker, registerUnread, scopeLabel } from './model.js';
import { didRun, labelsOf } from './ran-against.js';
import {
  brokenIn,
  broke,
  notCounted,
  prefixOf,
  registerKey,
  suitesOf,
} from './suites.js';
import { verdictOf } from './verdict.js';

/** @import { RunRecord, Scope, SiteFeed } from '../contracts/records.d.mts' */
/** @import { SiteEntry } from '../site-kit.types.d.mts' */

/**
 * The tests the verdict reads: each failed one, and one for each label a test
 * in the run has, so the card says what the page says.
 * @param {RunRecord} record
 */
function read(record) {
  const { results } = record;
  if (results === null) return null;
  const seen = new Set();
  return results.filter((t) => {
    if (broke(t)) return true;
    if (!didRun(t)) return false;
    const [label] = labelsOf({ ...record, results: [t] });
    return !seen.has(label) && Boolean(seen.add(label));
  });
}

/**
 * The first row of each scope: a suite's name shows its scope only when the
 * feed has several, so none may go missing.
 * @template {{ scope: Scope }} T
 * @param {T[]} rows
 */
const oneEach = (rows) => [
  ...new Map([...rows].reverse().map((r) => [scopeLabel(r.scope), r])).values(),
];

/**
 * `doc` with only what a card reads: each suite's latest run, the tests its
 * verdict names, and the quarantine rows for those tests. `verdictOf` gives the
 * same answer for both. The totals still count the whole run, so a test list
 * can be shorter than its total: this is for a card, not a feed to publish.
 * @param {SiteFeed} doc
 * @returns {SiteFeed}
 */
export function trimFeed(doc) {
  const suites = suitesOf(doc);
  const failed = new Set(
    suites.flatMap((s) =>
      brokenIn(s, new Set()).map((t) => registerKey(s.scope, t)),
    ),
  );
  const scopes = new Set(oneEach(doc.register));
  return {
    ...doc,
    // In the page's suite order: a suite with no declared place is listed where
    // it first reported, which may be a run this drops.
    runs: suites
      .flatMap((s) => s.latest?.records ?? [])
      .map((r) => ({ ...r, results: read(r), collected: null })),
    flaky: oneEach(doc.flaky),
    register: doc.register.filter(
      (r) => scopes.has(r) || failed.has(registerKey(r.scope, r)),
    ),
    features: null,
    tag_groups: null,
  };
}

/**
 * Feed sections the site would say it has nothing to show for.
 * @param {SiteFeed} doc
 */
function unmeasured(doc) {
  const measures = doc.assessments.filter((a) => !isRegisterMarker(a));
  const silent = measures.filter((a) => a.status === 'not-assessed').length;
  return [
    !doc.suites?.length && 'no expected suites are declared',
    !measures.length && 'quality measures',
    silent && `${silent} quality ${silent === 1 ? 'measure' : 'measures'}`,
    registerUnread(doc) && 'the quarantine list',
  ].filter(Boolean);
}

/**
 * Whether any run lists its tests. Trimming drops the lists, so the picker is
 * told; without one the site says it did not measure flakiness.
 * @param {SiteFeed} doc
 */
export const hasResults = (doc) => doc.runs.some((r) => r.results !== null);

/**
 * What a card shows: the site's own verdict, and what it did not measure.
 * @param {Pick<SiteEntry, 'latest' | 'has_results'>} site
 * @param {number} now
 */
export function cardFacts({ latest: doc, has_results }, now) {
  const prefix = prefixOf(doc);
  const missing = suitesOf(doc)
    .map((s) => [prefix(s.scope) + s.suite, notCounted(s, now)])
    .filter(([, problem]) => problem)
    .map(([suite, problem]) => `${suite} (${problem})`);
  return {
    ...verdictOf(doc, now),
    missing: [
      ...missing,
      ...(has_results ? [] : ['flaky tests']),
      ...unmeasured(doc),
    ],
  };
}
