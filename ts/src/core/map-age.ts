/**
 * Is the risk list (`.canary/critical-areas.json`) too old to rely on?
 *
 * The list ranks what was risky the day it was written, so an area added or
 * reshaped since is not in it. The proof-first pilot had `critical-paths` pass
 * on a list six months old without saying so.
 *
 * Same rule as katana's `mapFreshness` (#1325), which the engine cannot import
 * because a skill script ships on its own; `inventory-checks.test.ts` holds the
 * two to the same answers.
 */

export const DEFAULT_MAX_AGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A calendar date, or a date-time with an explicit offset. */
const ISO_8601 =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

const REMEDY = 're-run `canary critical-areas`';

const unknown = (why: string): string =>
  `the age of the risk list cannot be checked (${why}); ${REMEDY}`;

/**
 * What to say about the list's age, or null when it is current. A date that
 * cannot be checked is reported, never assumed current. `generated` is written
 * by the repository, so the raw value is never printed.
 */
export function mapAgeCaveat(generated: unknown, now: Date): string | null {
  if (generated === undefined || generated === null)
    return unknown('it has no `generated` date');
  const strict = typeof generated === 'string' && ISO_8601.test(generated);
  const at = strict ? Date.parse(generated) : NaN;
  if (Number.isNaN(at))
    return unknown('its `generated` is not an ISO-8601 date');
  const elapsed = now.getTime() - at;
  // Under a day ahead is clock skew.
  if (elapsed < -DAY_MS) return unknown('its `generated` is in the future');
  const days = Math.floor(elapsed / DAY_MS);
  if (days <= DEFAULT_MAX_AGE_DAYS) return null;
  return `the risk list is ${days} days old, so newer risky areas may be missing; ${REMEDY}`;
}
