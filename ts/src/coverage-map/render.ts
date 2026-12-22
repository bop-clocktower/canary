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
  IgnoreMatch,
  JourneyRow,
  PathMatch,
  UnclassifiedRow,
} from './map.js';
import { DEPTHS, type UnplacedReason } from './types.js';

export const PREVIEW_SCHEMA = 'canary.coverage-preview/0';

export interface Denominator {
  /** Files the tree listing returned (N9). */
  filesListed: number;
  /** Tracked files left out in dependency directories (N1). */
  skippedTracked: number;
  journeys: number;
  excludedJourneys: number;
  undeclaredJourneys: number;
  /** mapped + unmapped + exempt + ignoredDeployables (N7). */
  deployables: number;
  /**
   * Stub directories folded into an enclosing deployable, not counted in
   * `deployables`: their files count for the one they are folded into (T1).
   */
  folded: number;
  mapped: number;
  unmapped: number;
  /** `package` deployables no ignore rule matched. */
  exempt: number;
  ignoredDeployables: number;
  /**
   * Deployables and unclassified rows a manifest `ignore` rule leaves out of
   * `unmapped` and `unclassified`: ignoredDeployables + ignoredUnclassified.
   */
  ignored: number;
  /** Unclassified rows no `ignore` rule matched. */
  unclassified: number;
  ignoredUnclassified: number;
  endpoints: number;
  finderFailures: number;
  testFiles: number;
  unplaced: number;
  /** Test files inside an ignored directory, listed apart from unplaced (N5). */
  ignoredTests: number;
  overlappingPaths: number;
  /** Placed files whose suite also named levels no alias maps (S3). */
  unrecognisedLevels: number;
  /** Journey `paths` entries plus `ignore` rules. */
  manifestGlobs: number;
  /** Of `manifestGlobs`, the ones that matched nothing (N5, N6). */
  unmatchedGlobs: number;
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

const mappedOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => d.mapped && !d.exempt && d.ignored === null);

const exemptOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => d.exempt && d.ignored === null);

/** Journey paths that matched no listed file, and ignore rules no row. */
const unmatchedPathsOf = (m: CoverageMap): PathMatch[] =>
  m.pathMatches.filter((p) => p.files === 0);

const unmatchedIgnoresOf = (m: CoverageMap): IgnoreMatch[] =>
  m.ignoreMatches.filter((r) => r.rows === 0);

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
    filesListed: m.files,
    skippedTracked: m.skippedTracked.reduce((n, s) => n + s.files, 0),
    journeys: counted.length,
    excludedJourneys: m.journeys.length - counted.length,
    undeclaredJourneys: counted.filter((j) => j.undeclared).length,
    deployables: m.deployables.length,
    folded: m.folded.length,
    mapped: mappedOf(m).length,
    unmapped: unmappedOf(m).length,
    exempt: exemptOf(m).length,
    ignoredDeployables: ignoredOf(m).length,
    ignored: ignoredOf(m).length + ignoredUnclassifiedOf(m).length,
    unclassified: unclassifiedOf(m).length,
    ignoredUnclassified: ignoredUnclassifiedOf(m).length,
    endpoints: m.endpoints.length,
    finderFailures: m.finderFailures.length,
    testFiles: m.testFiles,
    unplaced: m.unplaced.length,
    ignoredTests: m.ignoredTests.length,
    overlappingPaths: m.overlaps.length,
    unrecognisedLevels: m.unrecognisedLevels.length,
    manifestGlobs: m.pathMatches.length + m.ignoreMatches.length,
    unmatchedGlobs: unmatchedPathsOf(m).length + unmatchedIgnoresOf(m).length,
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
    folded: m.folded,
    unclassified: m.unclassified,
    skippedTracked: m.skippedTracked,
    endpoints: m.endpoints,
    finderFailures: m.finderFailures,
    unplaced: m.unplaced,
    ignoredTests: m.ignoredTests,
    pathMatches: m.pathMatches,
    ignoreMatches: m.ignoreMatches,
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
    ignoredTestsSection(m),
    unmatchedSection(m),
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
    `- Files listed: ${d.filesListed} (${skippedText(m, d.skippedTracked)})`,
    `- Journeys: ${d.journeys} (${d.undeclaredJourneys} undeclared; ${d.excludedJourneys} excluded, not counted)`,
    `- Deployables: ${d.deployables} (${d.mapped} mapped; ${d.unmapped} unmapped; ${d.exempt} exempt (package); ${d.ignoredDeployables} ignored); folded into an enclosing deployable: ${d.folded}`,
    `- Unclassified directories: ${d.unclassified + d.ignoredUnclassified} (${d.unclassified} not ignored; ${d.ignoredUnclassified} ignored)`,
    `- Endpoints: ${d.endpoints} (reachability not graded at this level${failed})`,
    `- Test files: ${d.testFiles}; unplaced: ${d.unplaced}; in ignored directories: ${d.ignoredTests}`,
    `- Manifest globs: ${d.manifestGlobs} (${d.unmatchedGlobs} matched nothing)`,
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

function skippedText(m: CoverageMap, total: number): string {
  const what = `${total} tracked files skipped in dependency directories`;
  if (total === 0) return what;
  return `${what}: ${m.skippedTracked.map((s) => `${s.dir} ${s.files}`).join(', ')}`;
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
  if (m.folded.length > 0) {
    const list = m.folded.map((f) => `${f.id} (into ${f.into})`).join('; ');
    lines.push(
      '',
      `Folded into an enclosing deployable (${m.folded.length}): ${list}. A package.json with no bin, main or exports inside another deployable is part of it, so its files count there.`,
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

function ignoredTestsSection(m: CoverageMap): string {
  if (m.ignoredTests.length === 0) return '';
  return [
    `## Test files in ignored directories (${m.ignoredTests.length})`,
    '',
    ...m.ignoredTests.map(
      (t) => `- ${t.file} (${t.ignored.path}: ${t.ignored.reason})`,
    ),
  ].join('\n');
}

function unmatchedSection(m: CoverageMap): string {
  const rows = [
    ...unmatchedPathsOf(m).map(
      (p) => `- journey ${p.journey} paths "${p.path}": matched 0 files`,
    ),
    ...unmatchedIgnoresOf(m).map(
      (r) =>
        `- ignore "${r.path}" (${r.reason}): matched 0 deployable or unclassified directories`,
    ),
  ];
  if (rows.length === 0) return '';
  return [`## Globs that matched nothing (${rows.length})`, '', ...rows].join(
    '\n',
  );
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
