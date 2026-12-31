// site-card -- one site summed up for the picker (#1151, S9). No DOM here:
// canary-barda trims the feed with this file at build time, and the picker
// reads the trimmed feed back with it in the browser.

import { registerUnread } from './model.js';
import { notCounted, suitesOf, prefixOf } from './suites.js';
import { verdictOf } from './verdict.js';

/** @import { SiteFeed } from '../contracts/records.d.mts' */
/** @import { SiteEntry } from '../site-kit.types.d.mts' */

/**
 * `doc` with only each suite's latest run, without test lists, and without the
 * sections a card does not read. Still a valid canary.site/1 feed.
 * @param {SiteFeed} doc
 * @returns {SiteFeed}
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

/**
 * Feed sections the site would say it has nothing to show for.
 * @param {SiteFeed} doc
 */
function unmeasured(doc) {
  const measures = doc.assessments.filter((a) => a.source !== 'canary.katana');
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
