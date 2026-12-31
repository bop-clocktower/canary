// unreliable -- the tests that cannot be relied on, in words: flaky ones, and
// the skipped and removed ones from the katana register (#1151). No DOM here.

import { ageDays, isExpired, registerUnread } from './model.js';
import { descriptionsOf, prefixOf, testKey } from './suites.js';
import { capital, count, title } from './words.js';

/** @import { RegisterEntry, SiteFeed } from '../contracts/records.d.mts' */

/**
 * The feed's flaky tests, most often flaky first (D13).
 * @param {SiteFeed} doc
 */
export function flakyTests(doc) {
  const about = descriptionsOf(doc);
  const prefix = prefixOf(doc);
  return [...doc.flaky]
    .sort(
      (a, b) => b.flaky_runs - a.flaky_runs || a.title.localeCompare(b.title),
    )
    .map((f) => ({
      title: f.title,
      about: about.get(testKey(f.scope, f.suite, f)),
      often: `${f.flaky_runs} of ${f.window_runs} runs of ${prefix(f.scope)}${f.suite}`,
      file: f.file,
    }));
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
 * The register, oldest first, and why it was not read when it was not.
 * `undatable` rows have a date this page cannot age.
 * @param {SiteFeed} doc
 * @param {number} now
 */
export function skippedTests(doc, now) {
  const prefix = prefixOf(doc);
  const rows = [...doc.register].sort((a, b) => sortKey(a) - sortKey(b));
  return {
    unread: registerUnread(doc),
    undatable: rows.filter((r) => unageable(r, now)).length,
    rows: rows.map((r) => {
      const expired = isExpired(r, now);
      const due = `, ${expired ? 'was due back' : 'due back'} ${r.expires_on}`;
      return {
        title: r.title,
        expired,
        reason: capital(r.reason.replace(/^test: /, '')),
        extra: [r.cause && `Cause: ${r.cause}`, r.issue]
          .filter(Boolean)
          .join(', '),
        kind: title(r.kind),
        when: ` ${age(r, now)}${r.expires_on ? due : ''}`,
        prefix: prefix(r.scope),
        file: r.file,
      };
    }),
  };
}
