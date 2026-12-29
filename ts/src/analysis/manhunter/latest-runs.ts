/**
 * The latest run of each suite, and how the run-history section (#611) words
 * it. Pure: `history.ts` owns reading the store.
 */

import type { RunRecord } from '../../history/record.js';
import { byRunTime } from '../../util/order.js';

export function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/** The newest run per suite, by time (append order breaks ties). */
export function latestPerSuite(runs: RunRecord[]): RunRecord[] {
  const latest = new Map<string, RunRecord>();
  for (const run of runs) {
    const prev = latest.get(run.suite);
    if (!prev || byRunTime(run, prev) >= 0) {
      latest.set(run.suite, run);
    }
  }
  return [...latest.values()];
}

export function runFact(run: RunRecord): string {
  const [passed, failed, flaky, total] = [
    run.passed,
    run.failed,
    run.flaky,
    run.total,
  ].map((v) => v ?? 0);
  return (
    `suite ${run.suite}: latest run ${run.run_id} (${run.timestamp ?? 'no timestamp'}): ` +
    `${passed} passed, ${failed} failed, ${flaky} flaky of ${total}`
  );
}

export function failingEye(r: RunRecord): string {
  return `suite ${r.suite}: latest run ${r.run_id} has ${r.failed ?? 0} failed of ${plural(r.total ?? 0, 'test')}`;
}
