/**
 * The P1 report's counts and its preview JSON for tools. Every denominator
 * is computed here once, so the Markdown header (render.ts) and the JSON
 * print the same numbers. The JSON id is `canary.coverage-preview/0` until
 * P2 publishes `canary.coverage/1`.
 */
import { gateOutcome } from '../core/gate-result.js';
import type { RunCounts } from './build.js';
import type {
  CoverageMap,
  DeployableRow,
  IgnoreMatch,
  JourneyRow,
  PathMatch,
  UnclassifiedRow,
} from './map.js';
import { DEPTHS } from './types.js';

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

export const NO_RUNS: RunCounts = { runs: 0, results: 0 };

export const live = (m: CoverageMap): JourneyRow[] =>
  m.journeys.filter((j) => j.excluded === null);

export const unmappedOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => !d.mapped && !d.exempt && d.ignored === null);

const mappedOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => d.mapped && !d.exempt && d.ignored === null);

const exemptOf = (m: CoverageMap): DeployableRow[] =>
  m.deployables.filter((d) => d.exempt && d.ignored === null);

/** Journey paths that matched no listed file, and ignore rules no row. */
export const unmatchedPathsOf = (m: CoverageMap): PathMatch[] =>
  m.pathMatches.filter((p) => p.files === 0);

export const unmatchedIgnoresOf = (m: CoverageMap): IgnoreMatch[] =>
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
