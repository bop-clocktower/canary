/**
 * The P1 report: Markdown for people, preview JSON for tools. Both print
 * every denominator. The JSON id is `canary.coverage-preview/0` until P2
 * publishes `canary.coverage/1`; there is no "N of M" headline until cells
 * are graded from runs (P2).
 */
import { gateOutcome } from '../core/gate-result.js';
import type { RunCounts } from './build.js';
import type { Cell } from './grade.js';
import type {
  CoverageMap,
  DeployableRow,
  JourneyRow,
  UnclassifiedRow,
} from './map.js';
import { DEPTHS, type UnplacedReason } from './types.js';

export const PREVIEW_SCHEMA = 'canary.coverage-preview/0';

export interface Denominator {
  journeys: number;
  excludedJourneys: number;
  undeclaredJourneys: number;
  deployables: number;
  unmapped: number;
  /**
   * Deployables and unclassified rows a manifest `ignore` rule leaves out of
   * `unmapped` and `unclassified`.
   */
  ignored: number;
  /** Unclassified rows no `ignore` rule matched. */
  unclassified: number;
  endpoints: number;
  finderFailures: number;
  testFiles: number;
  unplaced: number;
  overlappingPaths: number;
  /** Placed files whose suite also named levels no alias maps (S3). */
  unrecognisedLevels: number;
  /**
   * `--runs` files read and the results they carried (N10): zero results
   * from one run reads apart from no run read at all.
   */
  runsRead: number;
  resultsRead: number;
}

const NO_RUNS: RunCounts = { runs: 0, results: 0 };

const live = (m: CoverageMap): JourneyRow[] =>
  m.journeys.filter((j) => j.excluded === null);

export const unmappedOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => !d.mapped && !d.exempt && d.ignored === null);

export const ignoredOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => d.ignored !== null);

export const ignoredUnclassifiedOf = (m: CoverageMap): UnclassifiedRow[] =>
  m.unclassified.filter((u) => u.ignored !== null);

export const unclassifiedOf = (m: CoverageMap): UnclassifiedRow[] =>
  m.unclassified.filter((u) => u.ignored === null);

/**
 * Deployables the map can owe coverage for: not an exempt `package` and not
 * ignored. Zero of these and zero journeys is the abstention denominator, so
 * a repo whose only marker is a root package.json maps nothing.
 */
export const mappableOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => !d.exempt && d.ignored === null);

/**
 * The gate denominator: live journeys plus deployables to map. Zero means
 * nothing was mapped, which `gateOutcome` turns into an abstention.
 */
export const checkedOf = (m: CoverageMap): number =>
  live(m).length + mappableOf(m).length;

export function denominator(
  m: CoverageMap,
  runs: RunCounts = NO_RUNS,
): Denominator {
  const counted = live(m);
  return {
    journeys: counted.length,
    excludedJourneys: m.journeys.length - counted.length,
    undeclaredJourneys: counted.filter((j) => j.undeclared).length,
    deployables: m.deployables.length,
    unmapped: unmappedOf(m).length,
    ignored: ignoredOf(m).length + ignoredUnclassifiedOf(m).length,
    unclassified: unclassifiedOf(m).length,
    endpoints: m.endpoints.length,
    finderFailures: m.finderFailures.length,
    testFiles: m.testFiles,
    unplaced: m.unplaced.length,
    overlappingPaths: m.overlaps.length,
    unrecognisedLevels: m.unrecognisedLevels.length,
    runsRead: runs.runs,
    resultsRead: runs.results,
  };
}

export function toJson(
  m: CoverageMap,
  runs: RunCounts = NO_RUNS,
): Record<string, unknown> {
  const checked = checkedOf(m);
  return {
    schema: PREVIEW_SCHEMA,
    static: 'files',
    // Additive gate fields (AGENTS.md new-gate checklist), decided by
    // gateOutcome. The CLI prints its own abstention payload (with reason
    // and first step) instead of this one, so a printed map says false.
    checked,
    abstained: gateOutcome({ checked, findings: [] }, 'gate').abstained,
    gitignore: m.gitignore,
    depths: [...DEPTHS],
    denominator: denominator(m, runs),
    journeys: m.journeys.map((j) => ({
      id: j.id,
      name: j.name,
      ui: j.ui,
      sources: j.sources,
      template: j.template,
      undeclared: j.undeclared,
      excluded: j.excluded,
      deployables: j.deployables,
      paths: j.paths,
      cells: j.cells,
    })),
    deployables: m.deployables.map((d) => ({
      id: d.id,
      kind: d.kind,
      markers: d.markers,
      mapped: d.mapped,
      exempt: d.exempt,
      ignored: d.ignored,
    })),
    unclassified: m.unclassified,
    endpoints: m.endpoints,
    finderFailures: m.finderFailures,
    unplaced: m.unplaced,
    overlaps: m.overlaps,
    unrecognisedLevels: m.unrecognisedLevels,
    suggestions: m.suggestions,
  };
}

export function renderMarkdown(
  m: CoverageMap,
  runs: RunCounts = NO_RUNS,
): string {
  return [
    header(m, runs),
    journeysSection(m),
    excludedSection(m),
    deployablesSection(m),
    endpointsSection(m),
    unplacedSection(m),
    suggestionsSection(m),
  ]
    .filter((s) => s !== '')
    .join('\n\n');
}

function header(m: CoverageMap, runs: RunCounts): string {
  const d = denominator(m, runs);
  const failed =
    d.finderFailures > 0 ? `; ${d.finderFailures} finder failure(s)` : '';
  const lines = [
    '# Coverage map (static level: files)',
    '',
    `- Journeys: ${d.journeys} (${d.undeclaredJourneys} undeclared; ${d.excludedJourneys} excluded, not counted)`,
    `- Deployables: ${d.deployables} (${d.unmapped} unmapped; ${d.ignored} ignored; ${d.unclassified} unclassified)`,
    `- Endpoints: ${d.endpoints} (reachability not graded at this level${failed})`,
    `- Test files: ${d.testFiles}; unplaced: ${d.unplaced}`,
    `- Runs read: ${d.runsRead}; results read: ${d.resultsRead}`,
  ];
  if (!m.gitignore) {
    lines.push(
      '',
      'Note: not a git checkout, so .gitignore was not applied (dependency, build and vendor directories were still skipped).',
    );
  }
  return lines.join('\n');
}

function cellText(c: Cell): string {
  if (c.state === undefined) return `files (${c.tests})`;
  // An ungraded cell with placed tests keeps its count visible.
  if (c.state === 'unknown' && c.tests > 0)
    return `${c.state}, files (${c.tests})`;
  return c.source === undefined ? c.state : `${c.state} (${c.source})`;
}

function journeyLabel(j: JourneyRow): string {
  const notes = [
    j.undeclared ? 'undeclared' : '',
    j.ui ? '' : 'no UI',
    j.template ?? '',
  ].filter((s) => s !== '');
  return notes.length > 0 ? `${j.id} (${notes.join(', ')})` : j.id;
}

function journeysSection(m: CoverageMap): string {
  const rows = live(m);
  if (rows.length === 0) {
    return '## Journeys\n\nNo journey is declared or named by a test. Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).';
  }
  const lines = [
    '## Journeys',
    '',
    `| Journey | ${DEPTHS.join(' | ')} |`,
    `| --- |${' --- |'.repeat(DEPTHS.length)}`,
    ...rows.map(
      (j) =>
        `| ${journeyLabel(j)} | ${DEPTHS.map((d) => cellText(j.cells[d])).join(' | ')} |`,
    ),
  ];
  if (m.overlaps.length > 0) {
    const list = m.overlaps
      .map((o) => `${o.file} (${o.journeys.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Overlapping paths (${m.overlaps.length}): ${list}. The paths of more than one journey match these files, so each counts for every one of them.`,
    );
  }
  if (m.unrecognisedLevels.length > 0) {
    const list = m.unrecognisedLevels
      .map((u) => `${u.file} (${u.levels.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Unrecognised levels (${m.unrecognisedLevels.length}): ${list}. These files are placed at their recognised levels only; no alias maps the levels shown.`,
    );
  }
  return lines.join('\n');
}

function excludedSection(m: CoverageMap): string {
  const rows = m.journeys.flatMap((j) =>
    j.excluded === null
      ? []
      : [
          `- ${j.id} (${j.template ?? 'manifest'}): ${j.excluded.reason}; ${j.excluded.issue}`,
        ],
  );
  return rows.length === 0
    ? ''
    : ['## Excluded journeys (not counted)', '', ...rows].join('\n');
}

function mappedText(d: DeployableRow): string {
  if (d.ignored !== null) return 'ignored';
  if (d.exempt) return 'exempt (package)';
  return d.mapped ? 'yes' : '**unmapped**';
}

function deployablesSection(m: CoverageMap): string {
  const lines = [
    '## Deployables',
    '',
    '| Deployable | Kind | Mapped |',
    '| --- | --- | --- |',
    ...m.deployables.map((d) => `| ${d.id} | ${d.kind} | ${mappedText(d)} |`),
  ];
  const un = unmappedOf(m);
  if (un.length > 0) {
    lines.push(
      '',
      `Unmapped deployables (${un.length}): ${un.map((d) => d.id).join(', ')}. No journey lists them and no test inside them is attributed to a journey.`,
    );
  }
  const ignored = [
    ...ignoredOf(m).map(
      (d) => `${d.id} (${d.ignored?.path}: ${d.ignored?.reason})`,
    ),
    ...ignoredUnclassifiedOf(m).map(
      (u) => `${u.id} (unclassified; ${u.ignored?.path}: ${u.ignored?.reason})`,
    ),
  ];
  if (ignored.length > 0) {
    lines.push(
      '',
      `Ignored (${ignored.length}): ${ignored.join('; ')}. Listed by the manifest \`ignore\`; not counted as unmapped or unclassified.`,
    );
  }
  const unclassified = unclassifiedOf(m);
  if (unclassified.length > 0) {
    const list = unclassified
      .map((u) => `${u.id} (${u.markers.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Unclassified (${unclassified.length}): ${list}. A marker was found that no kind rule recognises.`,
    );
  }
  return lines.join('\n');
}

function endpointsSection(m: CoverageMap): string {
  if (m.endpoints.length === 0 && m.finderFailures.length === 0) return '';
  const lines = [
    '## Endpoints',
    '',
    ...m.endpoints.map(
      (e) => `- ${e.deployable}: ${e.method} ${e.path} (${e.source})`,
    ),
  ];
  if (m.finderFailures.length > 0) {
    lines.push(
      '',
      'Finders that failed (their endpoints are unknown, not absent):',
      ...m.finderFailures.map(
        (f) => `- ${f.deployable}: ${f.finder}: ${f.error}`,
      ),
    );
  }
  return lines.join('\n');
}

const REASONS: Readonly<Record<UnplacedReason, string>> = {
  'no-journey': 'no journey',
  'no-depth': 'no depth',
  'ambiguous-deployable': 'more than one journey lists its deployable',
  'not-in-tree': 'result names a file not in the tree',
  'unknown-level': 'suite level not recognised',
};

function unplacedSection(m: CoverageMap): string {
  if (m.unplaced.length === 0) return '';
  return [
    `## Unplaced (${m.unplaced.length})`,
    '',
    ...m.unplaced.map(
      (u) =>
        `- ${u.file}${u.title === undefined ? '' : ` ("${u.title}")`}: ${REASONS[u.reason]}${u.level === undefined ? '' : ` ("${u.level}")`}`,
    ),
  ].join('\n');
}

function suggestionsSection(m: CoverageMap): string {
  if (m.suggestions.length === 0) return '';
  return [
    '## Suggested templates (not applied)',
    '',
    ...m.suggestions.map(
      (s) =>
        `- ${s.deployable} (${s.kind}) matches ${s.template}. To require its journeys, add "${s.template}" to "extends" in .canary/coverage.json.`,
    ),
  ].join('\n');
}
