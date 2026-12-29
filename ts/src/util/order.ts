/**
 * The shared time ordering for stored runs (#2139).
 *
 * Timestamps arrive as `Z`, `+00:00` or a local offset, depending on what wrote
 * the run, so comparing them as text can put the wrong run first. Everything
 * here compares the instant instead.
 */

const ISO_DATE = /^\d{4}-\d{2}(-\d{2})?$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The instant as epoch milliseconds, or null when the text is not an ISO 8601
 * date or date-time. A date-time with no zone is read as UTC: `Date.parse`
 * would use the machine's zone, so one history would order differently on two
 * machines.
 */
export function instantMs(raw: string | null | undefined): number | null {
  const text = raw?.trim() ?? '';
  const isDateTime = ISO_DATE_TIME.test(text);
  if (!isDateTime && !ISO_DATE.test(text)) return null;
  const ms = Date.parse(isDateTime && !ZONE.test(text) ? `${text}Z` : text);
  return Number.isNaN(ms) ? null : ms;
}

interface Timed {
  timestamp?: string | null;
}

/** A run with no readable time counts as the oldest. */
const runMs = (run: Timed): number =>
  instantMs(run.timestamp) ?? Number.NEGATIVE_INFINITY;

/**
 * Sort comparator, oldest first. Equal instants return 0, so a stable sort
 * keeps their append order. (Subtracting would give NaN for two unreadable
 * times.)
 */
export function byRunTime(a: Timed, b: Timed): number {
  const [x, y] = [runMs(a), runMs(b)];
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/** True when the run happened at or after `cutoffMs`. */
export function ranSince(run: Timed, cutoffMs: number): boolean {
  return runMs(run) >= cutoffMs;
}
