/**
 * Linear-time guards that measure growth, not a wall-clock budget (#2063,
 * #2060).
 *
 * A fixed `elapsed < 1000` bound measures the machine as much as the code: at
 * load average ~80 a 30 ms scan took ~2 s and went red with no code change.
 * Instead, the input is timed at size n and at size GROWTH * n in the same
 * test, and the ratio is asserted. Load slows both sizes alike, so it cancels.
 * At GROWTH 8 a linear scan reads ~8 and a quadratic one ~64, so the 24x
 * ceiling sits a factor of 3 from each.
 *
 * Each size is timed as the median of SAMPLES interleaved samples, so a stretch
 * of contention lands on both sizes and one stall cannot move the median.
 * Each size gets its own repetition count, so every sample lasts about
 * MIN_SAMPLE_MS whatever the input size (the #1813 lesson: one count for both
 * sizes made the large samples longer, more often preempted, and read high).
 *
 * The floor (`minRatio`) is the dead-instrument check, the ratio's version of
 * #2064's lower bound on `work.steps`: a thunk that never reaches the scan, or
 * an input the scan ignores, reads ~1 and fails instead of passing as linear.
 * It sits at 1.5, not nearer 8: a real scan with fixed per-call overhead (a
 * file read, say) reads 3-5x alone and read as low as 2.5x in a loaded suite.
 *
 * PATHOLOGICAL_MS is a coarse catch for a blowup the ratio cannot see, not the
 * bound: a sync scan blocks vitest's timer, so only an explicit check fires.
 *
 * A copy of ts/test/scaling-ratio-testkit.ts: the two packages share no test
 * code. Named `site-kit-*` so tsconfig.site-kit.json typechecks it with the
 * case-review tests that use it; not `*.test.ts`, so vitest never collects it.
 */
import { appendFileSync } from 'node:fs';

import { expect } from 'vitest';

export interface Shape {
  /** Size of the large input over the small one. */
  growth: number;
  /** Highest ratio that still reads as the expected shape. */
  maxRatio: number;
  /** Lowest ratio: below it the input size does not reach the timed work. */
  minRatio: number;
}

/** The default: linear reads ~8, quadratic ~64. */
export const LINEAR: Shape = { growth: 8, maxRatio: 24, minRatio: 1.5 };

/** A ceiling for one call on the large input: a pathological guard only. */
export const PATHOLOGICAL_MS = 10_000;

/**
 * The vitest timeout for a scaling test. A reading times each size about a
 * dozen times, twice when it is confirmed, and v8 coverage in a loaded full
 * suite slows the code under test by up to ~30x, so the 30 s default is tight.
 */
export const SCALING_TIMEOUT_MS = 120_000;

const SAMPLES = 7;
const MIN_SAMPLE_MS = 5;

export interface Reading {
  ratio: number;
  /** Median milliseconds per call at each size. */
  smallMs: number;
  largeMs: number;
}

function timeMs(run: () => unknown, reps: number): number {
  const start = performance.now();
  for (let i = 0; i < reps; i++) run();
  return performance.now() - start;
}

/** Warms `run` up, then returns how many calls make one MIN_SAMPLE_MS sample. */
function calibrate(run: () => unknown): number {
  run();
  let once = Infinity;
  for (let i = 0; i < 3; i++) once = Math.min(once, timeMs(run, 1));
  const reps = Math.max(1, Math.ceil(MIN_SAMPLE_MS / Math.max(once, 0.001)));
  // A batched sample warms up as a batch; a single call is already warm.
  if (reps > 1) timeMs(run, reps);
  return reps;
}

const median = (xs: number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/**
 * Median per-call time of `at(growth)` over that of `at(1)`. `at(m)` builds the
 * input at m times the base size and returns the call to time, so building
 * the input is never timed.
 */
export function measureScaling(
  at: (multiplier: number) => () => unknown,
  growth: number,
): Reading {
  const runSmall = at(1);
  const runLarge = at(growth);
  const repsSmall = calibrate(runSmall);
  const repsLarge = calibrate(runLarge);
  const small: number[] = [];
  const large: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    small.push(timeMs(runSmall, repsSmall) / repsSmall);
    large.push(timeMs(runLarge, repsLarge) / repsLarge);
  }
  const smallMs = median(small);
  const largeMs = median(large);
  return { ratio: largeMs / smallMs, smallMs, largeMs };
}

const inBand = (r: Reading, s: Shape) =>
  r.ratio >= s.minRatio && r.ratio <= s.maxRatio;

/**
 * Asserts `at` scales as `shape`. A reading outside the band is measured once
 * more and the second reading decides: a confirmatory re-measurement inside
 * one assertion, not a test retry, so a real quadratic (red on both) still
 * fails and a single descheduled stretch does not.
 */
export function expectScaling(
  at: (multiplier: number) => () => unknown,
  shape: Shape = LINEAR,
): Reading {
  let r = measureScaling(at, shape.growth);
  if (!inBand(r, shape)) r = measureScaling(at, shape.growth);
  // Opt-in record of every reading, for measuring the band under load. A file,
  // not the console, since vitest drops a passing test's console output.
  const log = process.env['CANARY_SCALING_LOG'];
  if (log) {
    appendFileSync(log, `${expect.getState().currentTestName}\t${show(r)}\n`);
  }
  const why = `${shape.growth}x input: ${show(r)}`;
  expect(r.ratio, why).toBeLessThanOrEqual(shape.maxRatio);
  expect(r.ratio, why).toBeGreaterThanOrEqual(shape.minRatio);
  expect(r.largeMs, why).toBeLessThan(PATHOLOGICAL_MS);
  return r;
}

const show = (r: Reading) =>
  `${r.largeMs.toFixed(3)}ms / ${r.smallMs.toFixed(3)}ms = ` +
  `${r.ratio.toFixed(1)}x`;
