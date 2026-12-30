/**
 * Deterministic scoring for the canary-ci-ready skill's five checks.
 *
 * The skill describes five pass/warn/fail checks. Flakiness and suite runtime
 * are scored from the run-history store (suite runtime is the p95 of recorded
 * run `duration_ms`, which `canary history record` writes since #956);
 * coverage-depth, assertion-quality and critical-paths from
 * `.canary/test-inventory.json`, which `canary inventory` writes (#957; scoring
 * in `inventory-checks.ts`; flakiness in `flakiness-check.ts`). A check without its input -- including suite
 * runtime over legacy runs that carry no duration -- reports `skip` and names
 * what is missing. It never passes, and the overall verdict never treats a skip
 * as a pass.
 *
 * Suite runtime is scored against the SKILL's absolute-threshold fallback
 * (5 / 10 minutes), not a perf baseline; the reason says so.
 *
 * Pure: callers read files and pass the results in, which keeps every rule here
 * testable without a filesystem.
 */
import {
  scoreInventoryChecks,
  type CriticalAreasInput,
  type InventoryInput,
} from './inventory-checks.js';
import type { FlakinessRetirement } from './flake-retirement.js';
import { scoreFlakyRuns } from './flakiness-check.js';
import type { WorkingTree } from './working-tree.js';

// Re-exported so both report renderers read one module: a direct import took
// `manhunter/readiness.ts` over the perf coupling threshold.
export { retirementNotes } from './flakiness-check.js';
export { workingTreeAt } from './working-tree.js';

interface ScoredRun {
  /** The flakiness window is per suite, newest first by timestamp (#1506). */
  suite?: string | null;
  timestamp?: string | null;
  duration_ms?: number | null;
  /** Which reader produced the run (#604); absent on legacy rows. */
  reporter_format?: string | null;
  tests?: { test_name: string; status: string; test_file?: string | null }[];
}

export type CheckVerdict = 'pass' | 'warn' | 'fail' | 'skip';
export type ReadinessVerdict =
  'ready' | 'incomplete' | 'not-ready' | 'abstained';

/**
 * The number a check scored, in a form a feed can carry without parsing the
 * prose `reason` (#1151 phase 2, P1). `null` when the check measured
 * nothing: a skip, a window too thin to judge, or a zero the reader could
 * not have observed. Null is never 0.
 */
export interface CheckMeasure {
  value: number;
  unit: 'ratio' | 'count' | 'ms';
  denominator: number;
}

export interface CiCheck {
  name: string;
  verdict: CheckVerdict;
  reason: string;
  measure: CheckMeasure | null;
  /**
   * The paths `measure.value` counts, when a check names them (#1751): for
   * coverage-depth, the areas at depth 0. Absent when the count is 0.
   */
  subjects?: string[];
}

export interface CiReadyReport {
  verdict: ReadinessVerdict;
  /** Checks that actually scored something. Skipped checks do NOT count. */
  checked: number;
  checks: CiCheck[];
  /**
   * Which deleted test files left the flakiness score (#1500), or null when
   * there was no run history for it to apply to.
   */
  retirement: FlakinessRetirement | null;
}

/**
 * The run-history store as ci-ready sees it: the stored runs, null when the
 * file does not exist, or the reason a store that EXISTS cannot be read
 * (EISDIR, EACCES, ...; #1132). Unreadable is not absent -- both history
 * checks skip naming the reason, never "no runs recorded".
 */
export type RunsInput = ScoredRun[] | null | { ok: false; reason: string };

export interface CiReadyInputs {
  runs: RunsInput;
  historyPath: string;
  /** Parsed `.canary/test-inventory.json`, or the reason it cannot be scored. */
  inventory: InventoryInput;
  /** Parsed `.canary/critical-areas.json`, or the reason it is unusable. */
  criticalAreas: CriticalAreasInput;
  /**
   * The checkout the inventory describes, so flakiness retirement can confirm
   * a file is gone from disk and not just from a stale inventory (#1561). Null
   * means nobody looked, and then nothing retires.
   */
  workingTree: WorkingTree | null;
}

/** The skip for a store that exists but cannot be read, or null. */
function unreadableSkip(name: string, runs: RunsInput): CiCheck | null {
  if (runs === null || Array.isArray(runs)) return null;
  return { name, verdict: 'skip', reason: runs.reason, measure: null };
}

function scoreFlakiness(inputs: CiReadyInputs): {
  check: CiCheck;
  retirement: FlakinessRetirement | null;
} {
  const name = 'flakiness';
  const { runs, historyPath, inventory, workingTree } = inputs;
  const unreadable = unreadableSkip(name, runs);
  if (unreadable) return { check: unreadable, retirement: null };
  if (!Array.isArray(runs) || runs.length === 0) {
    const reason = `no runs recorded in ${historyPath}`;
    return {
      check: { name, verdict: 'skip', reason, measure: null },
      retirement: null,
    };
  }
  return scoreFlakyRuns(runs, inventory, workingTree);
}

/**
 * 30 runs, but counted among runs that CARRY a duration, so the window can
 * reach further back than flakiness's. Thresholds from the SKILL's fallback.
 */
const RUNTIME_WINDOW_RUNS = 30;
const RUNTIME_WARN_MS = 5 * 60_000;
const RUNTIME_FAIL_MS = 10 * 60_000;

/** Nearest-rank percentile of a non-empty list. */
function nearestRank(values: number[], pct: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((pct / 100) * sorted.length);
  return sorted[Math.max(rank, 1) - 1]!;
}

function humanDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function runtimeVerdict(p95: number): CheckVerdict {
  if (p95 > RUNTIME_FAIL_MS) return 'fail';
  return p95 >= RUNTIME_WARN_MS ? 'warn' : 'pass';
}

function scoreRuntime(runs: RunsInput, historyPath: string): CiCheck {
  const name = 'suite-runtime';
  const unreadable = unreadableSkip(name, runs);
  if (unreadable) return unreadable;
  const durations = (Array.isArray(runs) ? runs : [])
    .map((r) => r.duration_ms)
    .filter((d): d is number => typeof d === 'number' && d > 0 && isFinite(d))
    .slice(-RUNTIME_WINDOW_RUNS);
  if (durations.length === 0) {
    return {
      name,
      verdict: 'skip',
      reason: `no run in ${historyPath} carries a duration_ms, so a p95 runtime cannot be computed`,
      measure: null,
    };
  }
  const p95 = nearestRank(durations, 95);
  return {
    name,
    verdict: runtimeVerdict(p95),
    reason: `p95 ${humanDuration(p95)} across ${durations.length} run(s) vs. absolute threshold (warn at 5m, fail over 10m)`,
    measure: { value: p95, unit: 'ms', denominator: durations.length },
  };
}

function readinessVerdict(checks: CiCheck[]): ReadinessVerdict {
  const scored = checks.filter((c) => c.verdict !== 'skip');
  if (scored.length === 0) return 'abstained';
  if (scored.some((c) => c.verdict === 'fail')) return 'not-ready';
  if (
    scored.length === checks.length &&
    scored.every((c) => c.verdict === 'pass')
  ) {
    return 'ready';
  }
  return 'incomplete';
}

/**
 * Why an `incomplete` report is not `ready`: checks that skipped, checks that
 * warned, or both. Naming only the skips printed "0 check(s) skipped" when a
 * warning was the whole reason.
 */
export function incompleteWhy(report: CiReadyReport): string {
  const skipped = report.checks.length - report.checked;
  const warned = report.checks.filter((c) => c.verdict === 'warn').length;
  return [
    ...(skipped > 0 ? [`${skipped} check(s) skipped for missing inputs`] : []),
    ...(warned > 0 ? [`${warned} check(s) warned`] : []),
  ].join(', ');
}

export function scoreCiReady(inputs: CiReadyInputs): CiReadyReport {
  const [coverage, assertions, criticalPaths] = scoreInventoryChecks(
    inputs.inventory,
    inputs.criticalAreas,
    new Date(),
  );
  const flakiness = scoreFlakiness(inputs);
  const checks: CiCheck[] = [
    coverage!,
    flakiness.check,
    assertions!,
    criticalPaths!,
    scoreRuntime(inputs.runs, inputs.historyPath),
  ];
  return {
    verdict: readinessVerdict(checks),
    checked: checks.filter((c) => c.verdict !== 'skip').length,
    checks,
    retirement: flakiness.retirement,
  };
}
