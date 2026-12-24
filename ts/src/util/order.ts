/**
 * Sort orders. A time sorts by instant (#2084): a store holds `Z`, `+00:00`,
 * other offsets and fractions side by side, and those do not sort as text.
 */

/** Python-style string comparison (code-point order). */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A run's time as an instant; a time with no zone is UTC, as `record` reads it. */
function instantOf(timestamp: unknown): number {
  if (typeof timestamp !== 'string') return -Infinity;
  const zoneless = /\d[T ]\d\d:[\d:.]+$/.test(timestamp);
  const ms = Date.parse(zoneless ? `${timestamp}Z` : timestamp);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/**
 * A copy of `rows`, oldest first. On a tie the given order stays, so in an
 * append log the later line is the newer. A row with no readable time counts as
 * the oldest.
 */
export function sortedByTime<T extends { timestamp?: unknown }>(
  rows: readonly T[],
): T[] {
  return rows
    .map((row) => ({ row, at: instantOf(row.timestamp) }))
    .sort((a, b) => (a.at === b.at ? 0 : a.at - b.at))
    .map(({ row }) => row);
}
