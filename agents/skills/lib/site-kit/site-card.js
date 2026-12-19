// site-card -- one site summed up for the picker (#1151, S9). No DOM here:
// canary-barda trims the feed with this file at build time, and the picker
// reads the trimmed feed back with it in the browser.

import { ABSENT, ago, registerUnread, timeProblem } from './model.js';
import {
  failedOf,
  hasFailed,
  notCounted,
  stateOf,
  suitesOf,
  suitesPassing,
} from './suites.js';

/**
 * `doc` with only each suite's latest run, without test lists, and without the
 * sections a card does not read. Still a valid canary.site/1 feed.
 */
export function trimFeed(doc) {
  const latest = new Set(suitesOf(doc).flatMap((s) => s.latest?.records ?? []));
  return {
    ...doc,
    runs: doc.runs
      .filter((r) => latest.has(r))
      .map((r) => ({ ...r, results: null, collected: null })),
    flaky: [],
    register: [],
    features: null,
    tag_groups: null,
  };
}

/** A current run with failures in it, whether or not it finished. */
function failing(s, now) {
  const { state } = stateOf(s.latest, now);
  if (hasFailed(s, state)) return true;
  return (
    ['cancelled', 'incomplete'].includes(state) &&
    (failedOf(s.latest) > 0 || s.latest.status === 'failed')
  );
}

/** Feed sections the site would say it has nothing to show for. */
function unmeasured(doc) {
  const measures = doc.assessments.filter((a) => a.source !== 'canary.katana');
  const silent = measures.filter((a) => a.status === 'not-assessed').length;
  return [
    !doc.suites?.length && 'no expected suites are declared',
    !measures.length && 'quality measures',
    silent && `${silent} quality measure(s)`,
    registerUnread(doc) && 'the quarantine list',
  ].filter(Boolean);
}

/**
 * Whether any run lists its tests. Trimming drops the lists, so the picker is
 * told; without one the site says it did not measure flakiness.
 */
export const hasResults = (doc) => doc.runs.some((r) => r.results !== null);

/** What a card shows: `{passing, state, lastRun, failed, missing}`. */
export function cardFacts({ latest: doc, has_results }, now) {
  const suites = suitesOf(doc);
  const { value, state } = suitesPassing(doc, now);
  const times = suites
    .map((s) => s.latest?.finished)
    .filter((t) => timeProblem(t, now) === null);
  const scopes = new Set(suites.map((s) => `${s.scope.id}/${s.scope.env}`));
  const nameOf = (s) => (scopes.size > 1 ? s.name : s.suite);
  const failed = suites.filter((s) => failing(s, now)).map(nameOf);
  const missing = suites
    .map((s) => [nameOf(s), notCounted(s, now)])
    .filter(([, problem]) => problem)
    .map(([suite, problem]) => `${suite} (${problem})`);
  return {
    passing: value,
    // Never `passing` without a denominator, and never quiet about a failure.
    state: failed.length ? 'failing' : (state ?? 'dark'),
    lastRun: times.length ? ago(Math.max(...times), now) : ABSENT,
    failed,
    missing: [
      ...missing,
      ...(has_results ? [] : ['flaky tests']),
      ...unmeasured(doc),
    ],
  };
}
