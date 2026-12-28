/**
 * Grade every journey's cells and read the headline (wildcat D3, criterion
 * 2). A journey is covered at every depth when each applicable depth is
 * `covered` or `waived`. With no live journey the headline abstains (null
 * counts), never "0 of 0". The second number leaves `manual` out, which
 * reads `unknown` until a catalog adapter exists (Decision 1).
 */
import type { CoverageMap, JourneyRow } from '../map.js';
import { DEPTHS, applies, type Depth } from '../types.js';
import { cutoffOf, gradeCell, staticOf, tally } from './cell.js';
import {
  labelCounts,
  passedLive,
  ranInWindow,
  resultCounts,
  type Window,
} from './ran-against.js';
import {
  COUNTS_AS_COVERED,
  type GradeInputs,
  type GradedMap,
  type GradedRow,
  type Grading,
  type Headline,
} from './types.js';

type Row = GradeInputs['results']['rows'][number];

interface Context {
  map: CoverageMap;
  inp: GradeInputs;
  rows: ReadonlyMap<string, readonly Row[]>;
  unreadable: GradeInputs['results']['sources'];
}

const AUTOMATED: readonly Depth[] = DEPTHS.filter((d) => d !== 'manual');
/** Depths that show a behavior is right against a real system. */
const LIVE_DEPTHS: readonly Depth[] = ['api', 'ui_e2e'];

export function gradeMap(map: CoverageMap, inp: GradeInputs): GradedMap {
  const ctx = context(map, inp);
  const journeys = map.journeys.map((j) => gradeJourney(j, ctx));
  const live = journeys.filter((j) => j.excluded === null);
  return {
    ...map,
    journeys,
    headline: headline(live, ctx),
    grading: grading(live, ctx),
    commit: inp.commit,
    runs: inp.runs,
  };
}

function context(map: CoverageMap, inp: GradeInputs): Context {
  const rows = new Map<string, Row[]>();
  for (const r of inp.results.rows) {
    const list = rows.get(r.file);
    if (list === undefined) rows.set(r.file, [r]);
    else list.push(r);
  }
  const unreadable = inp.results.sources.filter((s) => s.error !== null);
  return { map, inp, rows, unreadable };
}

function gradeJourney(j: JourneyRow, ctx: Context): GradedRow {
  const cells = DEPTHS.map((d) => [d, gradeDepth(j, d, ctx)] as const);
  return { ...j, graded: Object.fromEntries(cells) as GradedRow['graded'] };
}

const filesAt = (j: JourneyRow, depth: Depth, ctx: Context): string[] =>
  ctx.map.placements
    .filter((p) => p.journeys.includes(j.id) && p.depths.includes(depth))
    .map((p) => p.file);

const windowAt = (depth: Depth, inp: GradeInputs): Window => ({
  cutoffMs: cutoffOf(inp.nowMs, inp.windows[depth]),
  nowMs: inp.nowMs,
});

function gradeDepth(
  j: JourneyRow,
  depth: Depth,
  ctx: Context,
): GradedRow['graded'][Depth] {
  const { inp } = ctx;
  const files = filesAt(j, depth, ctx);
  const w = windowAt(depth, inp);
  const st = staticOf(
    files,
    depth,
    inp.wiring.byFile,
    inp.wiring.summary.unreadable,
  );
  const waiver = inp.waivers.find(
    (w) => w.journey === j.id && w.depth === depth,
  );
  const cell = gradeCell({
    depth,
    ui: j.ui,
    excluded: j.excluded !== null,
    tally: tally(files, ctx.rows, w.cutoffMs, w.nowMs),
    staticLevel: st.level,
    staticSource: st.source,
    waiver: waiver ?? null,
    unreadable: ctx.unreadable,
  });
  return { ...cell, ranAgainst: labelCounts(files, ctx.rows, w) };
}

const depthsOf = (j: JourneyRow, depths: readonly Depth[]): Depth[] =>
  depths.filter((d) => applies(d, j.ui));

const journeyPassedLive = (j: JourneyRow, ctx: Context): boolean =>
  depthsOf(j, LIVE_DEPTHS).some((d) =>
    passedLive(filesAt(j, d, ctx), ctx.rows, windowAt(d, ctx.inp)),
  );

/** Each result once, however many journeys and depths its file is at. */
function rowsInWindow(live: readonly JourneyRow[], ctx: Context): Set<Row> {
  const seen = new Set<Row>();
  for (const j of live)
    for (const d of depthsOf(j, DEPTHS))
      for (const f of filesAt(j, d, ctx))
        for (const r of ranInWindow(f, ctx.rows, windowAt(d, ctx.inp)))
          seen.add(r);
  return seen;
}

const everyDepth = (j: GradedRow, depths: readonly Depth[]): boolean =>
  depths.every(
    (d) =>
      j.graded[d].state === 'na' || COUNTS_AS_COVERED.has(j.graded[d].state),
  );

function headline(live: readonly GradedRow[], ctx: Context): Headline {
  if (live.length === 0)
    return {
      coveredEveryDepth: null,
      coveredEveryAutomatedDepth: null,
      passedLive: null,
      journeys: 0,
      abstained: true,
    };
  return {
    coveredEveryDepth: live.filter((j) => everyDepth(j, DEPTHS)).length,
    coveredEveryAutomatedDepth: live.filter((j) => everyDepth(j, AUTOMATED))
      .length,
    passedLive:
      ctx.inp.labels.labelled === 0
        ? null
        : live.filter((j) => journeyPassedLive(j, ctx)).length,
    journeys: live.length,
    abstained: false,
  };
}

function grading(live: readonly GradedRow[], ctx: Context): Grading {
  const { inp, map } = ctx;
  const placed = new Set(map.placements.map((p) => p.file));
  const { rows, ...results } = inp.results;
  const byId = new Map(live.map((j) => [j.id, j]));
  return {
    now: new Date(inp.nowMs).toISOString(),
    windows: inp.windows,
    cellsGraded: live.reduce((n, j) => n + depthsOf(j, DEPTHS).length, 0),
    rowsOnPlacedFiles: rows.filter((r) => placed.has(r.file)).length,
    results: { ...results, rows: rows.length },
    ci: inp.wiring.summary,
    ranAgainst: {
      ...inp.labels,
      inWindow: resultCounts(rowsInWindow(live, ctx)),
    },
    unusedWaivers: inp.waivers.filter(
      (w) => byId.get(w.journey)?.graded[w.depth].state !== 'waived',
    ),
  };
}
