/** Shapes and small helpers `canary audit` shares between its modules. */

import type { RanAgainst } from '../core/ran-against.js';

/** A result's label, or `unknown` when nobody gave a valid one. */
export type Label = RanAgainst | 'unknown';

export interface Shard {
  /** Suite and shard count: the shards of one split share it. */
  split: string;
  index: number;
}

/** One test that ran in one results file. A skipped test ran nothing. */
export interface TestRow {
  file: string;
  title: string;
  browser: string | null;
  label: Label;
  ms: number;
  shard: Shard | null;
}

/** One finished CI job from a job list. */
export interface Job {
  id: unknown;
  workflow: string;
  name: string;
  attempt: number;
  createdMs: number;
  startedMs: number;
  completedMs: number;
}

/** One folder of results. `job` is null when no single listed job matches. */
export interface JobResults {
  folder: string;
  job: Job | null;
  rows: TestRow[];
}

/** One CI run. `jobs` is null when it has no job list. */
export interface CiRun {
  name: string;
  jobs: Job[] | null;
  results: JobResults[];
}

export interface RunSet {
  runs: CiRun[];
  /** What was left out or could not be told, one sentence each. */
  notes: string[];
}

/** An input that is there but can't be trusted: exit 2, never a guess. */
export class AuditInputError extends Error {}

/** A parsed JSON object, keys not yet checked. */
export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `Map.groupBy`, which the ES2022 lib doesn't have. */
export function groupBy<T, K>(
  items: readonly T[],
  keyOf: (item: T) => K,
): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = out.get(key);
    if (group === undefined) out.set(key, [item]);
    else group.push(item);
  }
  return out;
}

export const sum = (values: readonly number[]): number =>
  values.reduce((a, b) => a + b, 0);
