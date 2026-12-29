/**
 * The grading vocabulary (wildcat D3, ADR 0056): a cell measures coverage,
 * not health. Its state says whether a test at that depth ran inside the
 * window; a failure is a marker on a `covered` cell, never a state. Counts
 * are test files (Decision 2). `na` and `excluded` cells are not counted;
 * `waived` counts toward "every depth" and is shown apart.
 */
import type { CiSummary, Wiring } from '../ci/wired.js';
import type { Waiver } from '../inputs/waivers.js';
import type { CoverageMap, JourneyRow } from '../map.js';
import type { LabelCheck } from '../results/mock-check.js';
import type { Results } from '../results/rows.js';
import type { Depth, RunCounts } from '../types.js';

export type { CoverageMap, JourneyRow };

/** What a result counts as: its label, or what canary's check made of it. */
export const LABELS = [
  'live',
  'disputed',
  'fake-backend',
  'mocked',
  'unknown',
] as const;
export type Label = (typeof LABELS)[number];
export type LabelCounts = Record<Label, number>;

export const CELL_STATES = [
  'covered',
  'stale',
  'skipped',
  'waived',
  'na',
  'gap',
  'unknown',
  'excluded',
] as const;
export type CellState = (typeof CELL_STATES)[number];

/** What a PR can prove without history: none < files < wired; unknown when CI could not be read. */
export type StaticLevel = 'none' | 'files' | 'wired' | 'unknown';

export const COUNTS_AS_COVERED: ReadonlySet<CellState> = new Set<CellState>([
  'covered',
  'waived',
]);

export interface GradedCell {
  state: CellState;
  static: StaticLevel;
  /** Placed test files at this journey and depth. */
  tests: number;
  /** Of `tests`, files with a result that ran inside the window. */
  fresh: number;
  /** Of `fresh`, files whose newest run failed. */
  failing: number;
  /** Of `fresh`, files whose newest run was blocked (catalog adapters, P6). */
  blocked: number;
  /** UTC day of the newest result that ran. */
  lastRun?: string;
  /** Why the state is `unknown`, naming the source; on `waived`, a source it could not read. */
  source?: string;
  /** The `<workflow>#<job>` for `wired`; the unread CI files for `unknown`. */
  staticSource?: string;
  marker?: 'failure' | 'slo-breach';
  waiver?: { reason: string; issue: string };
}

/** One cell's test files, counted against the window. */
export interface Tally {
  tests: number;
  fresh: number;
  failing: number;
  blocked: number;
  /** Files with any result that ran (pass, fail or blocked), in or out of the window. */
  ran: number;
  /** Files whose every result was skipped. */
  skippedOnly: number;
  /** Newest run time (ms) of a dated result that ran, or null. */
  lastRun: number | null;
}

export interface CellInput {
  depth: Depth;
  ui: boolean;
  excluded: boolean;
  tally: Tally;
  staticLevel: StaticLevel;
  staticSource: string | null;
  waiver: Waiver | null;
  /** Result sources that could not be read; each is named in an affected cell. */
  unreadable: readonly Results['sources'][number][];
}

export interface Headline {
  /** Live journeys covered or waived at every applicable depth; null when abstained. */
  coveredEveryDepth: number | null;
  /** The same, leaving `manual` out (Decision 1); null when abstained. */
  coveredEveryAutomatedDepth: number | null;
  /** Live journeys with an API or e2e test that passed against a live system; null when no result is labelled (ADR 0057). */
  passedLive: number | null;
  /** Live journeys: the denominator of every number here. */
  journeys: number;
  /** True when there is no live journey: no headline, not a pass. */
  abstained: boolean;
}

export interface Grading {
  /** ISO time the windows are measured back from. */
  now: string;
  windows: Record<Depth, number>;
  /** Live journeys x applicable depths; na and excluded cells not counted. */
  cellsGraded: number;
  /** Result rows whose file is a placed test file. */
  rowsOnPlacedFiles: number;
  results: Omit<Results, 'rows'> & { rows: number };
  ci: CiSummary;
  /** What the results ran against, and the labels canary lowered. */
  ranAgainst: LabelCheck & { inWindow: LabelCounts };
  /** Waivers whose cell is not `waived` (it is covered): remove them. */
  unusedWaivers: Waiver[];
}

export interface GradeInputs {
  results: Results;
  labels: LabelCheck;
  wiring: Wiring;
  waivers: readonly Waiver[];
  windows: Record<Depth, number>;
  nowMs: number;
  /** HEAD commit, or null outside git. */
  commit: string | null;
  runs: RunCounts;
}

export interface GradedRow extends JourneyRow {
  graded: Record<Depth, GradedCell & { ranAgainst: LabelCounts }>;
}

export interface GradedMap extends CoverageMap {
  journeys: GradedRow[];
  headline: Headline;
  grading: Grading;
  commit: string | null;
  runs: RunCounts;
}
