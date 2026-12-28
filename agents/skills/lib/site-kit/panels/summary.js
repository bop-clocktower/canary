// <canary-summary> -- a row of count tiles over the feed: suites passing,
// failed tests in each suite's latest run, distinct flaky tests, and the
// skipped/removed register.
//
// Counts only. A cross-suite pass rate would be the averaged "overall" number
// ADR 0036 rules out, so there is none. Each tile abstains on the same terms
// as the panel it summarizes: "—" plus the reason, never a 0 nothing measured.

import { CanaryPanel, el } from '../panel.js';
import { ABSENT, rateProblem, registerUnread } from '../model.js';
import { notCounted, stateOf, suitesOf, suitesPassing } from '../suites.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { LogicalRun, SuiteRow, Tile } from '../../site-kit.types.d.mts' */

/**
 * Why a suite's latest run is left out of failed tests, in a few words.
 * @param {LogicalRun | undefined} run
 * @param {number} now
 */
function leftOut(run, now) {
  if (!run) return 'never reported';
  if (run.incomplete) return 'missing shards';
  if (rateProblem(run)) return 'no tests counted';
  return stateOf(run, now).state;
}

/**
 * Only a run that says something about its suite today is summed: counting
 * the rest would turn "not measured" into a 0.
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {Tile}
 */
function failed(doc, now) {
  const suites = suitesOf(doc);
  const counts = (/** @type {SuiteRow} */ s) => notCounted(s, now) === null;
  const runs = /** @type {LogicalRun[]} */ (
    suites.filter(counts).map((s) => s.latest)
  );
  /** @type {Map<string, number>} */
  const reasons = new Map();
  for (const s of suites.filter((s) => !counts(s))) {
    const why = leftOut(s.latest, now);
    reasons.set(why, (reasons.get(why) ?? 0) + 1);
  }
  const left = suites.length - runs.length;
  const detail = [...reasons].map(([why, n]) => `${n} ${why}`).join(', ');
  const why = left
    ? `${left} suite(s) not counted in failed tests (${detail}).`
    : undefined;
  if (runs.length === 0) return { value: ABSENT, why };
  const n = runs.reduce((s, r) => s + r.totals.failed + r.totals.timed_out, 0);
  // A count over part of the suites is never green: red is real, 0 is partial.
  const state = n ? 'failing' : left ? undefined : 'passing';
  return { value: String(n), state, why };
}

/**
 * @param {SiteFeed} doc
 * @returns {Tile}
 */
function flaky(doc) {
  if (doc.flaky.length === 0 && doc.runs.every((r) => r.results === null))
    return {
      value: ABSENT,
      why: 'No run carries per-test results, so flakiness was not measured.',
    };
  const n = doc.flaky.length;
  return { value: String(n), state: n ? 'degraded' : 'passing' };
}

/**
 * @param {SiteFeed} doc
 * @returns {Tile}
 */
function register(doc) {
  const n = doc.register.length;
  // An empty register beside starling's not-assessed marker was never read
  // (#1199); without the marker, 0 is a real count.
  const unread = n === 0 ? registerUnread(doc) : null;
  if (unread)
    return { value: ABSENT, why: `Register not assessed: ${unread}.` };
  return { value: String(n), state: n ? 'degraded' : 'passing' };
}

/** @type {Array<['suites' | 'failed' | 'flaky' | 'register', string]>} */
const TILES = [
  ['suites', 'Suites passing'],
  ['failed', 'Failed tests'],
  ['flaky', 'Flaky tests'],
  ['register', 'Skipped & removed'],
];

export class Summary extends CanaryPanel {
  get heading() {
    return 'Summary';
  }

  get bodyClass() {
    return '';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    if (doc.runs.length === 0)
      return {
        nodes: [],
        abstentions: ['No runs in the feed, so there is nothing to sum up.'],
      };
    const now = this.now();
    const found = {
      suites: suitesPassing(doc, now),
      failed: failed(doc, now),
      flaky: flaky(doc),
      register: register(doc),
    };
    const items = TILES.map(([key, label]) => {
      const { value, state } = found[key];
      return el(
        'li',
        {
          'data-tile': key,
          class: 'card',
          ...(state ? { 'data-state': state } : {}),
        },
        el('span', { class: 'label' }, label),
        el('strong', {}, value),
      );
    });
    return {
      nodes: [el('ul', { class: 'stats' }, ...items)],
      abstentions: Object.values(found).flatMap((t) => (t.why ? [t.why] : [])),
    };
  }
}
