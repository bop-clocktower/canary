// <canary-flaky-skipped> -- tests that cannot be relied on: flaky ones from the
// feed's flaky[] (D13, criterion 23), then the skipped and removed ones from
// the katana register, oldest first (#1151). One row per test, never one per
// occurrence, and no author (the contract refuses one).
//
// "None" is said only of what was looked at. With no per-test results nothing
// measured flakiness, and an empty register beside starling's not-assessed
// marker was never read (#1199); both abstain with the reason instead.

import { CanaryPanel, el } from '../panel.js';
import { limited, rowsList } from '../lists.js';
import { flakyTests, skippedTests } from '../unreliable.js';
import { count } from '../words.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { Built } from '../../site-kit.types.d.mts' */

/** @param {ReturnType<typeof flakyTests>[number]} test */
const flakyRow = ({ title, about, often, file }) =>
  el(
    'li',
    { 'data-state': 'degraded', class: 'pair' },
    el(
      'div',
      {},
      el('strong', {}, title),
      about ? el('p', { class: 'about' }, about) : null,
    ),
    el(
      'div',
      {},
      el('span', { class: 'state' }, 'Flaky'),
      ` in ${often}`,
      el('p', {}, el('code', {}, file)),
    ),
  );

/**
 * @param {SiteFeed} doc
 * @returns {Built}
 */
function flaky(doc) {
  if (doc.flaky.length === 0) {
    if (doc.runs.length === 0)
      return {
        nodes: [],
        abstentions: ['No runs in the feed, so flakiness was not measured.'],
      };
    if (doc.runs.every((r) => r.results === null))
      return {
        nodes: [],
        abstentions: [
          'No run carries per-test results, so flakiness was not measured.',
        ],
      };
    return {
      nodes: [el('p', { class: 'note' }, 'No test flaked in these runs.')],
      abstentions: [],
    };
  }
  const rows = flakyTests(doc).map(flakyRow);
  return { nodes: limited(rows, 'flaky tests', rowsList), abstentions: [] };
}

/** @param {ReturnType<typeof skippedTests>['rows'][number]} row */
function skippedRow(row) {
  const { title, expired, reason, extra, kind, when, prefix, file } = row;
  return el(
    'li',
    { 'data-state': expired ? 'degraded' : 'dark', class: 'pair' },
    el(
      'div',
      {},
      el('strong', {}, title),
      el('p', { class: 'about' }, reason),
      extra ? el('p', { class: 'about' }, extra) : null,
    ),
    el(
      'div',
      {},
      el('span', { class: 'state' }, kind),
      when,
      el(
        'p',
        {},
        prefix ? el('span', { class: 'muted' }, prefix) : null,
        el('code', {}, file),
      ),
    ),
  );
}

/**
 * @param {SiteFeed} doc
 * @param {number} now
 * @returns {Built}
 */
function skipped(doc, now) {
  const { rows, unread, undatable } = skippedTests(doc, now);
  if (rows.length === 0)
    return unread
      ? {
          nodes: [],
          abstentions: [
            `Skipped and removed tests were not assessed: ${unread}.`,
          ],
        }
      : {
          nodes: [el('p', { class: 'note' }, 'No skipped or removed tests.')],
          abstentions: [],
        };
  return {
    nodes: limited(rows.map(skippedRow), 'skipped or removed tests', rowsList),
    abstentions: undatable
      ? [
          `${count(undatable, 'skipped or removed test has', 'skipped or removed tests have')} a date this page cannot age (clock skew or no real date).`,
        ]
      : [],
  };
}

export class FlakySkipped extends CanaryPanel {
  get heading() {
    return 'Flaky and skipped tests';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const parts = [flaky(doc), skipped(doc, this.now())];
    return {
      nodes: parts.flatMap((p) => p.nodes),
      abstentions: parts.flatMap((p) => p.abstentions),
    };
  }
}
