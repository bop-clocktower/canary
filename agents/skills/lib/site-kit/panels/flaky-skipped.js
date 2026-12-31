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
import { ageDays, isExpired, registerUnread } from '../model.js';
import { descriptionsOf, testKey, prefixOf } from '../suites.js';
import { capital, count, title } from '../words.js';

/** @import { FlakyTest, RegisterEntry, SiteFeed } from '../../contracts/records.d.mts' */
/** @import { Built } from '../../site-kit.types.d.mts' */

/**
 * @param {FlakyTest} f
 * @param {string | null | undefined} about
 * @param {string} prefix
 */
const flakyRow = (f, about, prefix) =>
  el(
    'li',
    { 'data-state': 'degraded', class: 'pair' },
    el(
      'div',
      {},
      el('strong', {}, f.title),
      about ? el('p', { class: 'about' }, about) : null,
    ),
    el(
      'div',
      {},
      el('span', { class: 'state' }, 'Flaky'),
      ` in ${f.flaky_runs} of ${f.window_runs} runs of ${prefix}${f.suite}`,
      el('p', {}, el('code', {}, f.file)),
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
  const about = descriptionsOf(doc);
  const prefix = prefixOf(doc);
  const rows = [...doc.flaky]
    .sort(
      (a, b) => b.flaky_runs - a.flaky_runs || a.title.localeCompare(b.title),
    )
    .map((f) =>
      flakyRow(f, about.get(testKey(f.scope, f.suite, f)), prefix(f.scope)),
    );
  return { nodes: limited(rows, 'flaky tests', rowsList), abstentions: [] };
}

/**
 * The row's age as text; a date the reader's clock cannot age says why.
 * @param {RegisterEntry} r
 * @param {number} now
 */
function age(r, now) {
  const days = ageDays(r.recorded_at, now);
  if (!Number.isFinite(days)) return 'on no real date';
  if (days < 0) return 'on a date in the future (clock skew)';
  return days === 0 ? 'today' : `${count(days, 'day')} ago`;
}

/**
 * @param {RegisterEntry} r
 * @param {number} now
 */
const unageable = (r, now) => !(ageDays(r.recorded_at, now) >= 0);

/**
 * Oldest first; a row with no real date sorts last.
 * @param {RegisterEntry} r
 */
const sortKey = (r) => {
  const t = Date.parse(r.recorded_at);
  return Number.isFinite(t) ? t : Infinity;
};

/**
 * @param {RegisterEntry} r
 * @param {number} now
 * @param {string} prefix
 */
function registerRow(r, now, prefix) {
  const expired = isExpired(r, now);
  const extra = [r.cause && `Cause: ${r.cause}`, r.issue]
    .filter(Boolean)
    .join(', ');
  const due = r.expires_on
    ? `, ${expired ? 'was due back' : 'due back'} ${r.expires_on}`
    : '';
  return el(
    'li',
    { 'data-state': expired ? 'degraded' : 'dark', class: 'pair' },
    el(
      'div',
      {},
      el('strong', {}, r.title),
      el('p', { class: 'about' }, capital(r.reason.replace(/^test: /, ''))),
      extra ? el('p', { class: 'about' }, extra) : null,
    ),
    el(
      'div',
      {},
      el('span', { class: 'state' }, title(r.kind)),
      ` ${age(r, now)}${due}`,
      el(
        'p',
        {},
        prefix ? el('span', { class: 'muted' }, prefix) : null,
        el('code', {}, r.file),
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
  if (doc.register.length === 0) {
    const unread = registerUnread(doc);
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
  }
  const prefix = prefixOf(doc);
  const rows = [...doc.register].sort((a, b) => sortKey(a) - sortKey(b));
  const skewed = rows.filter((r) => unageable(r, now)).length;
  return {
    nodes: limited(
      rows.map((r) => registerRow(r, now, prefix(r.scope))),
      'skipped or removed tests',
      rowsList,
    ),
    abstentions: skewed
      ? [
          `${count(skewed, 'skipped or removed test has', 'skipped or removed tests have')} a date this page cannot age (clock skew or no real date).`,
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
