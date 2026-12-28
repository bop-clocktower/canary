/**
 * `canary.coverage/1`, the graded map for tools (wildcat). Counts come from
 * denominator.ts and the grading, so they match the Markdown. `null` means
 * "not graded in this phase", never zero: `unmappedEndpoints` until P3
 * grades reachability, `gaps[].suggestion` until P5.
 */
import { gateOutcome } from '../../core/gate-result.js';
import {
  CELL_STATES,
  type GradedMap,
  type GradedRow,
} from '../grading/types.js';
import { DEPTHS, type RunCounts } from '../types.js';
import { checkedOf, denominator } from './denominator.js';

export const COVERAGE_SCHEMA = 'canary.coverage/1';

/**
 * The denominator every `canary.coverage/1` payload carries, the CLI's
 * abstention payload included, so both have the same shape.
 */
export const denominatorOf = (g: GradedMap, runs: RunCounts = g.runs) => ({
  ...denominator(g, runs),
  cellsGraded: g.grading.cellsGraded,
  unmappedEndpoints: null,
});
export type CoverageDenominator = ReturnType<typeof denominatorOf>;

const journeyJson = (j: GradedRow): Record<string, unknown> => ({
  id: j.id,
  name: j.name,
  ui: j.ui,
  sources: j.sources,
  template: j.template,
  undeclared: j.undeclared,
  excluded: j.excluded,
  deployables: j.deployables,
  paths: j.paths,
  cells: j.graded,
});

const gapsOf = (g: GradedMap) =>
  g.journeys
    .filter((j) => j.excluded === null)
    .flatMap((j) =>
      DEPTHS.filter((d) => j.graded[d].state === 'gap').map((depth) => ({
        journey: j.id,
        depth,
        suggestion: null,
      })),
    );

export function toJson(
  g: GradedMap,
  runs: RunCounts = g.runs,
): Record<string, unknown> {
  const checked = checkedOf(g);
  return {
    schema: COVERAGE_SCHEMA,
    generatedAt: g.grading.now,
    commit: g.commit,
    depths: [...DEPTHS],
    states: [...CELL_STATES],
    // Additive gate fields (AGENTS.md new-gate checklist). The CLI prints
    // its own abstention payload, so a printed map says false.
    checked,
    abstained: gateOutcome({ checked, findings: [] }, 'gate').abstained,
    headline: g.headline,
    gitignore: g.gitignore,
    denominator: denominatorOf(g, runs),
    grading: g.grading,
    journeys: g.journeys.map(journeyJson),
    gaps: gapsOf(g),
    deployables: g.deployables.map((d) => ({
      id: d.id,
      kind: d.kind,
      markers: d.markers,
      mapped: d.mapped,
      exempt: d.exempt,
      ignored: d.ignored,
    })),
    folded: g.folded,
    unclassified: g.unclassified,
    skippedTracked: g.skippedTracked,
    endpoints: g.endpoints,
    finderFailures: g.finderFailures,
    unplaced: g.unplaced,
    ignoredTests: g.ignoredTests,
    pathMatches: g.pathMatches,
    ignoreMatches: g.ignoreMatches,
    overlaps: g.overlaps,
    unrecognisedLevels: g.unrecognisedLevels,
    suggestions: g.suggestions,
  };
}
