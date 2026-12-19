// site-card -- one site summed up for the picker (#1151, S9). No DOM here:
// canary-barda trims the feed with this file at build time, and the picker
// reads the trimmed feed back with it in the browser.

import { ABSENT, ago, registerUnread, timeProblem } from './model.js';
import { notCounted, suitesOf, suitesPassing } from './suites.js';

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

/** What a card shows: `{passing, state, lastRun, missing}`. */
export function cardFacts(doc, now) {
  const suites = suitesOf(doc);
  const { value, state, why } = suitesPassing(doc, now);
  const times = suites
    .map((s) => s.latest?.finished)
    .filter((t) => timeProblem(t, now) === null);
  const silent = doc.assessments.filter(
    (a) => a.status === 'not-assessed' && a.source !== 'canary.katana',
  ).length;
  const missing = suites
    .map((s) => [s.suite, notCounted(s, now)])
    .filter(([, problem]) => problem)
    .map(([suite, problem]) => `${suite} (${problem})`);
  if (why) missing.push('no expected suites are declared');
  if (silent) missing.push(`${silent} quality measure(s)`);
  if (registerUnread(doc)) missing.push('the quarantine list');
  return {
    passing: value,
    state: state ?? 'dark',
    lastRun: times.length ? ago(Math.max(...times), now) : ABSENT,
    missing,
  };
}
