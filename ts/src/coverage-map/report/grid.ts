/**
 * The graded grid and the headline (wildcat D3, criterion 2). Every count
 * printed says what it counted (T2), and a headline over zero journeys
 * abstains instead of reading "0 of 0" (T3). A cell reads its state, then
 * its static level and test-file count when it has tests:
 * `covered + failure (1 fresh, 1 failing) · wired (2)`.
 */
import type {
  CellState,
  GradedCell,
  GradedMap,
  GradedRow,
  Grading,
  Headline,
} from '../grading/types.js';
import { DEFAULT_HISTORY } from '../results/collect.js';
import { DEPTHS } from '../types.js';
import { md } from '../../core/md-code.js';

// Repository text (ids, paths, issues, sources, errors) is `md` where it is
// interpolated, as in render.ts (#2015). Enums and counts print as they are.
const names = (values: readonly string[]): string =>
  values.map((v) => md(v)).join(', ');

const coveredText = (c: GradedCell): string => {
  const marker = c.marker === undefined ? '' : ` + ${c.marker}`;
  const failing = c.failing > 0 ? `, ${c.failing} failing` : '';
  return `covered${marker} (${c.fresh} fresh${failing})`;
};

const STATE_TEXT: Readonly<Record<CellState, (c: GradedCell) => string>> = {
  covered: coveredText,
  stale: (c) =>
    `stale (last run ${c.lastRun === undefined ? 'undated' : md(c.lastRun)})`,
  skipped: () => 'skipped (every result skipped)',
  waived: (c) =>
    `waived (${c.waiver === undefined ? 'no issue' : md(c.waiver.issue)})`,
  na: () => 'na',
  gap: () => 'gap',
  unknown: (c) =>
    `unknown (${c.source === undefined ? 'no source named' : md(c.source)})`,
  excluded: () => 'excluded',
};

export function cellText(c: GradedCell): string {
  const state = STATE_TEXT[c.state](c);
  return c.tests > 0 ? `${state} · ${c.static} (${c.tests})` : state;
}

export function headlineLines(h: Headline): string[] {
  if (h.abstained)
    return [
      '**Headline: abstained** (0 journeys to grade; this is not a pass). Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).',
    ];
  const n = h.journeys;
  return [
    `**${h.coveredEveryDepth} of ${n} journeys covered at every depth** (${h.coveredEveryAutomatedDepth} of ${n} at every automated depth, manual left out)`,
  ];
}

/** `runFiles`: the `--runs` files read, named beside the results they carried. */
export function gradingLines(g: Grading, runFiles: number): string[] {
  const windows = DEPTHS.map((d) => `${d} ${g.windows[d]}`).join(', ');
  return [
    `- Cells graded: ${g.cellsGraded} (live journeys x applicable depths; na and excluded cells not counted)`,
    resultsLine(g, runFiles),
    sourcesLine(g.results),
    ciLine(g.ci),
    `- Window (days): ${windows}; measured back from ${g.now}`,
    `- Waivers on covered cells (remove them): ${g.unusedWaivers.length}`,
  ];
}

/** The one results-read count: from `--runs` and from the other sources. */
function resultsLine(g: Grading, runFiles: number): string {
  const r = g.results;
  const unjoinable = r.sources.reduce((n, s) => n + s.unjoinable, 0);
  const counts = `${r.fromRuns} from ${runFiles} --runs file(s); ${r.rows - r.fromRuns} from ${r.sources.length} source(s)`;
  return `- Results read: ${r.rows} (${counts}); on placed test files: ${g.rowsOnPlacedFiles}; unjoinable paths: ${unjoinable}`;
}

const HISTORY: Readonly<Record<Grading['results']['defaultHistory'], string>> =
  {
    read: 'read',
    absent: 'absent (optional)',
    replaced: 'not read (--history named another)',
  };

const listed = (items: readonly string[], sep: string): string =>
  items.length === 0 ? '' : `${sep}${items.join(', ')}`;

function sourcesLine(r: Grading['results']): string {
  const bad = r.sources.filter((s) => s.error !== null);
  const list = listed(
    bad.map((s) => `${md(s.path)} (${md(s.error ?? '')})`),
    ': ',
  );
  const read = r.sources.length - bad.length;
  return `- Result sources: ${read} read, ${bad.length} unreadable${list}${undatedPart(r)}; default history store (${DEFAULT_HISTORY}): ${HISTORY[r.defaultHistory]}`;
}

/** Sources with rows they gave no time for: those rows are never fresh. */
function undatedPart(r: Grading['results']): string {
  const undated = r.sources.filter((s) => s.undated > 0);
  if (undated.length === 0) return '';
  const named = undated.map((s) => `${md(s.path)} (${s.undated} row(s))`);
  return `; ${undated.length} with no timestamp, so never fresh: ${named.join(', ')}`;
}

function ciLine(ci: Grading['ci']): string {
  const unread =
    ci.unreadable.length === 0
      ? ''
      : ` (${names(ci.unreadable.map((u) => u.file))})`;
  return `- CI (GitHub Actions): ${ci.workflows} workflow file(s); ${ci.jobs} job(s) on pull_request, push or schedule; ${ci.offTrigger} job(s) on other triggers, not counted; ${ci.unreadable.length} unreadable${unread}; wired test files: ${ci.wiredFiles}`;
}

function journeyLabel(j: GradedRow): string {
  const notes = [
    j.undeclared ? 'undeclared' : '',
    j.ui ? '' : 'no UI',
    md(j.template ?? ''),
  ].filter((s) => s !== '');
  return notes.length > 0 ? `${md(j.id)} (${notes.join(', ')})` : md(j.id);
}

const row = (j: GradedRow): string =>
  `| ${journeyLabel(j)} | ${DEPTHS.map((d) => cellText(j.graded[d])).join(' | ')} |`;

/** The live journeys x depths, with the overlap, level and waiver notes. */
export function gridSection(m: GradedMap): string {
  const rows = m.journeys.filter((j) => j.excluded === null);
  if (rows.length === 0)
    return '## Journeys\n\nNo journey is declared or named by a test. Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).';
  const lines = [
    '## Journeys',
    '',
    `| Journey | ${DEPTHS.join(' | ')} |`,
    `| --- |${' --- |'.repeat(DEPTHS.length)}`,
    ...rows.map(row),
  ];
  return [...lines, ...notes(m)].join('\n');
}

function notes(m: GradedMap): string[] {
  const out: string[] = [];
  const overlaps = m.overlaps.map(
    (o) => `${md(o.file)} (${names(o.journeys)})`,
  );
  if (overlaps.length > 0)
    out.push(
      '',
      `Overlapping paths (${overlaps.length}): ${overlaps.join('; ')}. The paths of more than one journey match these files, so each counts for every one of them.`,
    );
  const levels = m.unrecognisedLevels.map(
    (u) => `${md(u.file)} (${names(u.levels)})`,
  );
  if (levels.length > 0)
    out.push(
      '',
      `Unrecognised levels (${levels.length}): ${levels.join('; ')}. These files are placed at their recognised levels only; no alias maps the levels shown.`,
    );
  const unused = m.grading.unusedWaivers.map(
    (w) => `${md(w.journey)} ${w.depth} (${md(w.issue)})`,
  );
  if (unused.length > 0)
    out.push(
      '',
      `Waivers on covered cells (${unused.length}): ${unused.join('; ')}. The cell is covered, so the waiver can be removed.`,
    );
  return out;
}
