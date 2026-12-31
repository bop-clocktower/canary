/**
 * Entries in the quarantine record whose date has passed.
 *
 * Katana reads the same file first, and refuses one that is linked or isn't a
 * record. Nothing here writes to it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Unchecked } from '../types.js';

export const RECORD = '.canary/quarantine.json';

/** An entry with a date. */
export interface Dated {
  file: string;
  test: string;
  /** The date as written. */
  expiry: string;
}

export interface Expiries {
  expired: Dated[];
  /** Entries whose date can't be read, so nobody knows if it has passed. */
  unreadable: (Unchecked & { file: string })[];
}

const DAY = /^\d{4}-\d\d-\d\d$/;
const DAY_FIRST = /^\d{4}-\d\d-\d\d(?:T|$)/;

/** When `expiry` ends, or NaN. A plain day lasts until it is over in UTC. */
function endOf(expiry: string): number {
  if (!DAY_FIRST.test(expiry)) return Number.NaN;
  const day = expiry.slice(0, 10);
  // Date parsing can roll 31 February over into March.
  const start = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return Number.NaN;
  if (start.toISOString().slice(0, 10) !== day) return Number.NaN;
  return Date.parse(DAY.test(expiry) ? `${day}T23:59:59.999Z` : expiry);
}

/** The entries under `top` that carry a date. */
function datedEntries(top: string): Dated[] {
  const path = join(top, RECORD);
  if (!existsSync(path)) return [];
  const doc = JSON.parse(readFileSync(path, 'utf-8')) as {
    entries?: (Record<string, unknown> | null)[];
  };
  return (doc.entries ?? []).flatMap((entry) => {
    const field = (key: string): string => String(entry?.[key] ?? '').trim();
    const expiry = field('expiry');
    if (expiry === '') return [];
    return [{ file: field('file'), test: field('test'), expiry }];
  });
}

/**
 * Which entries have run out at `now`. A test can have several entries, since
 * the record keeps old ones. The latest date is the one that counts.
 */
export function expiredIn(top: string, now: Date): Expiries {
  const latest = new Map<string, Dated>();
  const unreadable: Expiries['unreadable'] = [];
  for (const entry of datedEntries(top)) {
    const { file, test, expiry } = entry;
    const end = endOf(expiry);
    if (Number.isNaN(end)) {
      const reason = `its date in ${RECORD}, "${expiry}", is not written as YYYY-MM-DD`;
      unreadable.push({ file, name: test, reason });
      continue;
    }
    const key = `${file}\u0000${test}`;
    const other = latest.get(key);
    if (!other || endOf(other.expiry) < end) latest.set(key, entry);
  }
  const expired = [...latest.values()].filter(
    (entry) => endOf(entry.expiry) < now.getTime(),
  );
  return { expired, unreadable };
}
