// register -- the katana ledger as register[] rows (fork C).
//
// Author identity never reaches a public feed. A row with no provenance
// (katana writes '' when git history was unavailable) cannot carry the
// required recorded_at/commit/reason, so it is left out and counted rather
// than given an invented date.

import {
  loadLedger,
  DEFAULT_LEDGER,
} from '../../canary-signal/scripts/sources.mjs';
import {
  isCalendarDate,
  isRepoPath,
  isTimestamp,
} from '../../../lib/contracts/field-checks.mjs';

const REQUIRED = ['test', 'file', 'kind', 'reason', 'commit'];

/** The provenance fields a ledger row lacks; [] when it can be a register row. */
function missingFields(r) {
  const missing = REQUIRED.filter((f) => !r[f]);
  // The validator's own checks: a feed with one refused row is refused whole.
  if (r.file && !isRepoPath(r.file)) missing.push('repo-relative file');
  if (!isTimestamp(r.date)) missing.push('date');
  return missing;
}

const skipNote = (r, missing) =>
  `ledger row ${r.file || '?'} :: ${r.test || '?'}: no ${missing.join(', ')}`;

function toRow(r, scope) {
  return {
    scope,
    title: r.test,
    file: r.file,
    kind: r.kind,
    reason: r.reason,
    recorded_at: r.date,
    commit: r.commit,
    cause: r.cause || null,
    // v1 ledgers wrote the tracker link as `ticket` (#781).
    issue: r.issue || r.ticket || null,
    expires_on: isCalendarDate(r.expiry) ? r.expiry : null,
  };
}

/** katana writes '' for no expiry. */
const stated = (v) => v !== undefined && v !== null && v !== '';

/** The row stays: a typo in its expiry is no reason to hide a quarantine. */
const expiryNote = (r) =>
  `ledger row ${r.file} :: ${r.test}: expiry ${JSON.stringify(r.expiry)} is not a real YYYY-MM-DD date, so it is carried with no expiry`;

export function registerRows(ledgerRows, scope) {
  const rows = [];
  const skipped = [];
  const unreadable = [];
  for (const r of ledgerRows) {
    const missing = missingFields(r);
    if (missing.length) skipped.push(skipNote(r, missing));
    else {
      rows.push(toRow(r, scope));
      if (stated(r.expiry) && !isCalendarDate(r.expiry))
        unreadable.push(expiryNote(r));
    }
  }
  return { rows, skipped, unreadable };
}

/**
 * The ledger at `file` (or katana's default path when null) as register rows.
 * `unread` is why no ledger was read (a dark default path), else null: the
 * feed carries it as a not-assessed marker, because `rows: []` alone cannot
 * tell an unread ledger from an empty one (#1199). A dark ledger and each
 * left-out row are also named in `notes`.
 * @throws when a ledger the caller named is missing or malformed
 */
export function ledgerRegister(file, scope, notes) {
  // parse-args initialises an unset value flag to null: null = not named.
  const ledger = loadLedger(file ?? DEFAULT_LEDGER, file !== null);
  const unread = ledger.state === 'dark' ? ledger.reason : null;
  if (unread) notes.push(unread);
  const { rows, skipped, unreadable } = registerRows(ledger.rows, scope);
  notes.push(...skipped.map((s) => `left out ${s}`), ...unreadable);
  return { rows, unread };
}
