/**
 * Attribution (wildcat D7): a test file's journeys come from the suite
 * (`features` on its results), then journey `paths`, then the one journey
 * listing the deployable it sits in. Overlapping journey `paths` credit
 * the file to every matching journey and mark the placement, so the report
 * can show the overlap (S1, option A). Nothing vanishes: a file with no
 * journey, no depth or a suite level no alias knows is `unplaced`, with
 * the reason. Two journeys sharing
 * a deployable make a file `ambiguous-deployable`, never coverage for both.
 */
import { normalizeLevel, type DepthEvidence } from './depth.js';
import { ownerOf } from './discover.js';
import { matchesAny } from './glob.js';
import type { RunResult } from './runs.js';
import type {
  Deployable,
  Depth,
  Journey,
  Placement,
  Unplaced,
  UnplacedReason,
} from './types.js';

export interface PlaceContext {
  journeys: readonly Journey[];
  deployables: readonly Deployable[];
  results: ReadonlyMap<string, readonly RunResult[]>;
}

type JourneyPick =
  { journeys: string[]; overlap?: true } | { reason: UnplacedReason };

export function placeFile(
  file: string,
  evidence: DepthEvidence,
  ctx: PlaceContext,
): Placement | Unplaced {
  const results = ctx.results.get(file) ?? [];
  const pick = pickJourneys(file, results, ctx);
  if ('reason' in pick) return { file, reason: pick.reason };
  const unknown = unknownLevels(results);
  if (unknown.length > 0)
    return { file, reason: 'unknown-level', level: unknown.join(', ') };
  const depths = suiteDepths(results) ?? evidence.depths;
  if (depths.length === 0) return { file, reason: 'no-depth' };
  const placed: Placement = {
    file,
    journeys: pick.journeys,
    depths,
    tags: evidence.tags,
  };
  if (pick.overlap) placed.overlappingPaths = true;
  return placed;
}

function suiteDepths(results: readonly RunResult[]): Depth[] | null {
  const depths = new Set<Depth>();
  for (const r of results) {
    const d = r.level === null ? null : normalizeLevel(r.level);
    if (d !== null) depths.add(d);
  }
  return depths.size === 0 ? null : [...depths];
}

/**
 * Levels the suite stated that no alias maps, once each, in order. A file
 * with one is unplaced rather than placed by the runner or by its other
 * levels: the suite said something the map cannot read, and that is shown.
 */
function unknownLevels(results: readonly RunResult[]): string[] {
  const out = new Set<string>();
  for (const r of results)
    if (r.level !== null && normalizeLevel(r.level) === null) out.add(r.level);
  return [...out];
}

function pickJourneys(
  file: string,
  results: readonly RunResult[],
  ctx: PlaceContext,
): JourneyPick {
  const said = results.filter((r) => r.features !== null);
  if (said.length > 0) {
    const named = [...new Set(said.flatMap((r) => r.features ?? []))].sort();
    return named.length > 0 ? { journeys: named } : { reason: 'no-journey' };
  }
  const live = ctx.journeys.filter((j) => j.excluded === null);
  const byPath = live.filter((j) => matchesAny(file, j.paths)).map((j) => j.id);
  if (byPath.length > 1) return { journeys: byPath, overlap: true };
  if (byPath.length === 1) return { journeys: byPath };
  return byDeployable(file, live, ctx.deployables);
}

function byDeployable(
  file: string,
  live: readonly Journey[],
  deployables: readonly Deployable[],
): JourneyPick {
  const owner = ownerOf(file, deployables);
  const listing =
    owner === null
      ? []
      : live.filter((j) => j.deployables.includes(owner.id)).map((j) => j.id);
  if (listing.length === 1) return { journeys: listing };
  return {
    reason: listing.length > 1 ? 'ambiguous-deployable' : 'no-journey',
  };
}
