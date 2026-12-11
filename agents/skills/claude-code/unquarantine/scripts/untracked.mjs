// untracked -- the rows the audit answers without a marker or a tracker.
//
//   removed  a katana deletion record: the test is gone, nothing to lift
//   unit     a parked suite that is not a test file (#1323): a Postman
//            collection or a Maestro flow moved into a quarantine folder,
//            written with `unit`. There is no marker to find, so it is never
//            `stale`; it runs again when it is moved back, so a trial cannot
//            lift it (that would mean running Newman or Maestro). It is listed,
//            and actionable only once past its `expiry`.

import { isUnit } from '../../canary-katana/scripts/ledger.mjs';

/** How a parked unit is lifted; `trial` and `verdict` refuse with it. */
export const UNIT_LIFT =
  'lift it by hand: move it out of the quarantine folder, then drop its ledger row';

/** katana's allowlist (D7): a typo `unit` is an ordinary row here too. */
export const isUnitRow = isUnit;

/** A katana `removed` row: a phantom when the test is still there, else a record. */
export function removedRow(base, loc, file) {
  if (loc.found) {
    return {
      ...base,
      class: 'stale',
      line: loc.line,
      why: `recorded as removed, but the test is still in ${file} (a phantom removal)`,
    };
  }
  return {
    ...base,
    class: 'removed',
    why: 'a deletion record: the test is gone, so there is no marker to lift',
  };
}

/** Past a stated expiry; '' or an unreadable date is never past. */
function pastExpiry(expiry, now) {
  const at = Date.parse(expiry ?? '');
  return Boolean(expiry) && !Number.isNaN(at) && at < now;
}

/**
 * A row with `unit`. Its file gone: `stale`, since it was lifted or moved.
 * No `issue`: `unlinked`, exactly as an ordinary row would be (D8). Otherwise
 * `unit`: listed, and actionable only once its expiry has passed (D5).
 */
export function unitRow(row, base, now, present) {
  if (!present)
    return {
      ...base,
      unit: row.unit,
      class: 'stale',
      why: `${row.file} no longer exists: the ${row.unit} was lifted or moved; drop its ledger row`,
    };
  if (!row.issue)
    return {
      ...base,
      unit: row.unit,
      class: 'unlinked',
      why: `a parked ${row.unit} with no issue field: name the issue it waits on`,
    };
  const expired = pastExpiry(row.expiry, now);
  const parked = `a parked ${row.unit}, not run while it is in ${row.marker || 'its quarantine folder'}`;
  const why = expired
    ? `quarantine expired ${row.expiry}: ${UNIT_LIFT}`
    : `${parked}${row.expiry ? `; revisit by ${row.expiry}` : ''}`;
  return { ...base, unit: row.unit, class: 'unit', expired, why };
}

/** Throw before a trial or a settle acts on a unit row. */
export function refuseUnit(row) {
  if (!isUnitRow(row)) return;
  throw new Error(
    `"${row.test}" is a parked ${row.unit}, which a trial cannot run: ${UNIT_LIFT}; refusing to settle`,
  );
}

/** The audit's unit tallies; nothing at all when the ledger has no unit row. */
export function unitTally(results) {
  const units = results.filter((r) => r.class === 'unit');
  if (!units.length) return {};
  return { units_expired: units.filter((r) => r.expired).length };
}
