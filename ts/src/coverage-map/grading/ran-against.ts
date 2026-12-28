/**
 * What the results in a window ran against, and whether a file passed live
 * (ADR 0057). Separate from cell.ts: a label never changes a cell's state.
 */
import type { ResultRow } from '../results/rows.js';
import { RAN, latest, msOf } from './cell.js';

export const LABELS = [
  'live',
  'disputed',
  'fake-backend',
  'mocked',
  'unknown',
] as const;
type Label = (typeof LABELS)[number];
export type LabelCounts = Record<Label, number>;
type Rows = ReadonlyMap<string, readonly ResultRow[]>;

export interface Window {
  cutoffMs: number;
  nowMs: number;
}

const labelIn = (r: ResultRow): Label =>
  r.disputed ? 'disputed' : (r.ranAgainst ?? 'unknown');

export function countLabels(labels: Iterable<Label>): LabelCounts {
  const out: LabelCounts = {
    live: 0,
    disputed: 0,
    'fake-backend': 0,
    mocked: 0,
    unknown: 0,
  };
  for (const l of labels) out[l] += 1;
  return out;
}

/** The file's rows that ran inside the window. */
export const ranInWindow = (file: string, rows: Rows, w: Window): ResultRow[] =>
  (rows.get(file) ?? []).filter((r) => {
    const ms = msOf(r);
    return (
      RAN.has(r.outcome) && ms !== null && ms >= w.cutoffMs && ms <= w.nowMs
    );
  });

/** Test files by label; a file under two labels counts once under each. */
export const labelCounts = (
  files: readonly string[],
  rows: Rows,
  w: Window,
): LabelCounts =>
  countLabels(
    files.flatMap((f) => [...new Set(ranInWindow(f, rows, w).map(labelIn))]),
  );

/** Single results by label. */
export const resultCounts = (rows: Iterable<ResultRow>): LabelCounts =>
  countLabels([...rows].map(labelIn));

/**
 * True when a file's newest live run is in the window with no failure. Rows
 * outside the window can be left out first: the newest one inside it is the
 * newest there is, or there is none.
 */
export const passedLive = (
  files: readonly string[],
  rows: Rows,
  w: Window,
): boolean =>
  files.some((f) => {
    const live = ranInWindow(f, rows, w).filter((r) => labelIn(r) === 'live');
    return live.length > 0 && latest(live).outcome === 'pass';
  });
