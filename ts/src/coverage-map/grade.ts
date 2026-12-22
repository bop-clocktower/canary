/**
 * Cells at the P1 `files` static level. No run history is read, so no cell
 * is `covered`, `stale` or `skipped` yet (P2). A cell with test files has
 * no `state` until P2 grades it; one without reads `gap`. `manual` reads
 * `unknown` without a catalog adapter, never `gap` (criterion 15); manual
 * tests placed by a suite level still count.
 */
import {
  DEPTHS,
  applies,
  type Depth,
  type Journey,
  type Placement,
} from './types.js';

export type CellState = 'gap' | 'na' | 'excluded' | 'unknown';

export interface Cell {
  static: 'files' | 'none';
  tests: number;
  state?: CellState;
  source?: string;
}

export const NO_ADAPTER = 'no catalog adapter';

export function gradeCells(
  j: Journey,
  placements: readonly Placement[],
): Record<Depth, Cell> {
  const mine = placements.filter((p) => p.journeys.includes(j.id));
  const entries = DEPTHS.map(
    (d) =>
      [d, cell(j, d, mine.filter((p) => p.depths.includes(d)).length)] as const,
  );
  return Object.fromEntries(entries) as Record<Depth, Cell>;
}

function cell(j: Journey, depth: Depth, tests: number): Cell {
  const level = tests > 0 ? 'files' : 'none';
  if (j.excluded !== null) return { static: level, tests, state: 'excluded' };
  if (!applies(depth, j.ui)) return { static: level, tests, state: 'na' };
  // Placed manual tests are evidence and keep their count; the cell stays
  // `unknown` until P2 grades it. Only an empty cell names the adapter.
  if (depth === 'manual')
    return tests > 0
      ? { static: 'files', tests, state: 'unknown' }
      : { static: 'none', tests: 0, state: 'unknown', source: NO_ADAPTER };
  return tests > 0
    ? { static: 'files', tests }
    : { static: 'none', tests: 0, state: 'gap' };
}
