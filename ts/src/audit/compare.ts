/** Before and after: the same number for two sets of CI runs. */
import { median } from './times.js';
import { sum } from './types.js';

/** Fewer runs than this on either side get numbers and no verdict. */
const MIN_RUNS = 5;
/** Two-sided 5%, the usual line for "more than chance". */
const Z = 1.96;

export type Verdict = 'shorter' | 'longer' | 'no clear change';

export interface Change {
  beforeMs: number | null;
  nowMs: number | null;
  /** Null when either side has fewer than {@link MIN_RUNS} values. */
  verdict: Verdict | null;
}

const win = (before: number, now: number): number =>
  now === before ? 0.5 : Number(now < before);

/**
 * The Mann-Whitney test: how often a run from one set beats a run from the
 * other. It needs no bell curve, and one very slow run can't decide it.
 */
function verdictOf(before: readonly number[], now: readonly number[]): Verdict {
  const wins = sum(now.flatMap((n) => before.map((b) => win(b, n))));
  const pairs = before.length * now.length;
  const spread = Math.sqrt((pairs * (before.length + now.length + 1)) / 12);
  const z = (wins - pairs / 2) / spread;
  if (Math.abs(z) < Z) return 'no clear change';
  return z > 0 ? 'shorter' : 'longer';
}

export function change(
  before: readonly number[],
  now: readonly number[],
): Change {
  const enough = Math.min(before.length, now.length) >= MIN_RUNS;
  return {
    beforeMs: median(before),
    nowMs: median(now),
    verdict: enough ? verdictOf(before, now) : null,
  };
}
