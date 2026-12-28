/**
 * Result rows for grading (wildcat D3): one per test result, from `--runs`
 * files, test reports or the local history store, reduced to what a cell
 * needs: the test file it joins on, an outcome, and when it ran.
 */
import { isAbsolute, relative, sep } from 'node:path';

import { labelOf, type LabelRead } from '../../core/ran-against.js';
import type { RunResult } from '../inputs/runs.js';

/** `blocked` comes from catalog adapters (P6); automated readers never emit it. */
export type Outcome = 'pass' | 'fail' | 'blocked' | 'skipped';

export interface ResultRow extends LabelRead {
  file: string;
  outcome: Outcome;
  /** ISO time the run started, or null when the source did not date it. */
  at: string | null;
  /** Labelled live, but its test file has a mock (mock-check.ts). */
  disputed?: true;
}

/** One results source: a `--results` file or a history store. */
export interface SourceRead {
  path: string;
  kind: 'report' | 'history';
  /** Named on the command line. The default history store is not. */
  named: boolean;
  rows: number;
  /** Rows whose test file could not be made relative to the root. */
  unjoinable: number;
  /** Rows the source gave no time for: dated null, so never fresh. */
  undated: number;
  /** Why it could not be read, or null. */
  error: string | null;
}

export interface Results {
  rows: ResultRow[];
  sources: SourceRead[];
  /** Rows from `--runs` files; the rest came from `sources`. */
  fromRuns: number;
  /** The default history store: read, absent (it is optional), or replaced by --history. */
  defaultHistory: 'read' | 'absent' | 'replaced';
}

/**
 * canary statuses to outcomes. A status this table does not know, or none,
 * reads `skipped`: a result that cannot show it ran never makes a cell
 * `covered`. `interrupted` ran and did not pass, so it is a failure.
 */
const OUTCOMES: ReadonlyMap<string, Outcome> = new Map<string, Outcome>([
  ['passed', 'pass'],
  ['flaky', 'pass'],
  ['failed', 'fail'],
  ['timed_out', 'fail'],
  ['interrupted', 'fail'],
  ['blocked', 'blocked'],
  ['skipped', 'skipped'],
]);

export const outcomeOf = (status: string | undefined): Outcome =>
  OUTCOMES.get(status ?? '') ?? 'skipped';

const labelFields = ({ ranAgainst, badLabel }: LabelRead): LabelRead => ({
  ...(ranAgainst === undefined ? {} : { ranAgainst }),
  ...(badLabel === undefined ? {} : { badLabel }),
});

export const fromRunResults = (results: readonly RunResult[]): ResultRow[] =>
  results.map((r) => ({
    file: r.file,
    outcome: outcomeOf(r.status),
    at: r.at ?? null,
    ...labelFields(r),
  }));

/** One report result: a report has no run label, only each test's own. */
export const reportRow = (
  file: string,
  r: { status?: string; ran_against?: unknown },
  at: string | null,
): ResultRow => ({
  file,
  outcome: outcomeOf(r.status),
  at,
  ...labelOf(undefined, r.ran_against),
});

export function failedSource(
  path: string,
  kind: SourceRead['kind'],
  named: boolean,
  error: string,
): SourceRead {
  return { path, kind, named, rows: 0, unjoinable: 0, undated: 0, error };
}

/**
 * A source path for output: relative to the root when under it, else to the
 * working directory. `canary.coverage/1` and the report never carry an
 * absolute machine path (a home directory names its owner).
 */
export function shownPath(abs: string, root: string, cwd: string): string {
  const under = relative(root, abs);
  const up = under === '..' || under.startsWith(`..${sep}`);
  const rel =
    under === '' || up || isAbsolute(under) ? relative(cwd, abs) : under;
  return rel.split(sep).join('/') || '.';
}

/** Rows a source left undated (`at: null`). */
export const undatedOf = (rows: readonly ResultRow[]): number =>
  rows.filter((r) => r.at === null).length;
