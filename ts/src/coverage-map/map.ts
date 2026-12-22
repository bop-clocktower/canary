/**
 * Assemble the P1 map at the `files` static level: deployables (mapped,
 * unmapped, or exempt `package`), journeys x depths cells, endpoints,
 * unplaced items and template suggestions.
 */
import { placeFile, type PlaceContext } from './attribute.js';
import { isTestEvidence, runnerDepths } from './depth.js';
import { ownerOf, relativeTo, type Discovery } from './inputs/discover.js';
import { runFinders, type EndpointFinder } from './inputs/endpoints.js';
import { matchesAny } from './glob.js';
import { gradeCells, type Cell } from './grade.js';
import type { IgnoreRule } from './inputs/manifest.js';
import { notInTree, resultsByFile, type RunResult } from './inputs/runs.js';
import {
  suggestTemplates,
  type Suggestion,
  type Template,
} from './inputs/templates.js';
import type { SkippedTracked } from './inputs/tree.js';
import type {
  Deployable,
  Depth,
  Endpoint,
  FinderFailure,
  Folded,
  Journey,
  Placement,
  ReadFile,
  Unclassified,
  Unplaced,
} from './types.js';

// A row's cell type, so report/render.ts reads it over the edge it has (#2015).
export type { Cell };

export interface JourneyRow extends Journey {
  cells: Record<Depth, Cell>;
}

export interface DeployableRow extends Deployable {
  mapped: boolean;
  /** `package` deployables are covered through the journeys that use them. */
  exempt: boolean;
  /** The manifest `ignore` rule that matched: listed, never counted unmapped. */
  ignored: IgnoreRule | null;
}

/** An unclassified directory, with the manifest `ignore` rule that matched. */
export interface UnclassifiedRow extends Unclassified {
  ignored: IgnoreRule | null;
}

/** A test file more than one journey's `paths` match; it counts for each. */
export interface PathOverlap {
  file: string;
  journeys: string[];
}

/** A placed file whose suite also named levels no alias maps (S3). */
export interface UnrecognisedLevels {
  file: string;
  levels: string[];
}

/** How many listed files one journey `paths` entry matched (N6). */
export interface PathMatch {
  journey: string;
  path: string;
  files: number;
}

/**
 * How many deployable and unclassified rows one `ignore` rule matched. An
 * ignore rule matches directory ids, so rows, not files, are what it
 * reaches; 0 is a stale or mistyped rule (N5).
 */
export interface IgnoreMatch extends IgnoreRule {
  rows: number;
}

/** A test file inside an ignored directory: listed, never unplaced (N5). */
export interface IgnoredTest {
  file: string;
  ignored: IgnoreRule;
}

export interface CoverageMap {
  gitignore: boolean;
  files: number;
  /** Tracked files left out of `files` in dependency directories (N1). */
  skippedTracked: SkippedTracked[];
  testFiles: number;
  journeys: JourneyRow[];
  deployables: DeployableRow[];
  /** Stub directories folded into an enclosing deployable (T1). */
  folded: Folded[];
  unclassified: UnclassifiedRow[];
  endpoints: Endpoint[];
  finderFailures: FinderFailure[];
  placements: Placement[];
  unplaced: Unplaced[];
  /** Test files a deployable or unclassified row an ignore rule matched holds. */
  ignoredTests: IgnoredTest[];
  /** Every journey `paths` entry with the count of listed files it matched. */
  pathMatches: PathMatch[];
  /** Every `ignore` rule with the count of rows it matched. */
  ignoreMatches: IgnoreMatch[];
  overlaps: PathOverlap[];
  unrecognisedLevels: UnrecognisedLevels[];
  suggestions: Suggestion[];
}

export interface MapInputs {
  files: readonly string[];
  gitignore: boolean;
  /** Tracked files the listing skipped in dependency directories. */
  skippedTracked?: readonly SkippedTracked[];
  discovery: Discovery;
  journeys: readonly Journey[];
  results: readonly RunResult[];
  templates: readonly Template[];
  extended: readonly string[];
  finders: readonly EndpointFinder[];
  read: ReadFile;
  /** Manifest `ignore` rules, matched against deployable and unclassified ids. */
  ignore?: readonly IgnoreRule[];
}

export function buildMap(inp: MapInputs): CoverageMap {
  const { deployables, unclassified } = inp.discovery;
  const ignore = inp.ignore ?? [];
  const results = resultsByFile(inp.results);
  const tests = inp.files.filter((f) => isTestEvidence(f) || results.has(f));
  const rows = [...deployables, ...unclassified].map((r) => ({
    id: r.id,
    ignored: ignoredBy(r.id, ignore),
  }));
  const placed = placeTests(tests, inp, results, rows);
  const found = runFinders(
    inp.finders,
    deployables,
    owned(inp.files, deployables),
    inp.read,
  );
  return {
    gitignore: inp.gitignore,
    files: inp.files.length,
    skippedTracked: [...(inp.skippedTracked ?? [])],
    testFiles: tests.length,
    journeys: inp.journeys.map((j) => ({
      ...j,
      cells: gradeCells(j, placed.placements),
    })),
    deployables: deployables.map((d) => ({
      ...d,
      mapped: isMapped(d, inp.journeys, placed.placements, deployables),
      exempt: d.kind === 'package',
      ignored: ignoredBy(d.id, ignore),
    })),
    folded: [...inp.discovery.folded],
    unclassified: unclassified.map((u) => ({
      ...u,
      ignored: ignoredBy(u.id, ignore),
    })),
    endpoints: found.endpoints,
    finderFailures: found.failures,
    ...placed,
    pathMatches: pathMatches(inp.journeys, inp.files),
    ignoreMatches: ignore.map((r) => ({
      ...r,
      rows: rows.filter((row) => matchesAny(row.id, [r.path])).length,
    })),
    ...placementNotes(placed.placements),
    suggestions: suggestTemplates(deployables, inp.templates, inp.extended),
  };
}

/** A deployable or unclassified row id, with the ignore rule it matched. */
interface IgnoreRow {
  id: string;
  ignored: IgnoreRule | null;
}

type Placed = Pick<CoverageMap, 'placements' | 'unplaced' | 'ignoredTests'>;

/**
 * Place every test file. One the map could not place inside an ignored row
 * is ignored with it (N5); results naming a file not in the tree are
 * unplaced after the rest, never dropped.
 */
function placeTests(
  tests: readonly string[],
  inp: MapInputs,
  results: ReadonlyMap<string, readonly RunResult[]>,
  rows: readonly IgnoreRow[],
): Placed {
  const { deployables } = inp.discovery;
  const ctx: PlaceContext = {
    journeys: inp.journeys,
    results,
    ownerOf: (f) => ownerOf(f, deployables)?.id ?? null,
  };
  const out: Placed = { placements: [], unplaced: [], ignoredTests: [] };
  for (const file of tests) {
    const p = placeFile(file, runnerDepths(file, inp.read(file)), ctx);
    const rule = 'reason' in p ? ignoredHolder(file, rows) : null;
    if (rule !== null) out.ignoredTests.push({ file, ignored: rule });
    else if ('reason' in p) out.unplaced.push(p);
    else out.placements.push(p);
  }
  out.unplaced.push(...notInTree(inp.results, new Set(inp.files)));
  return out;
}

/** Every journey `paths` entry with the count of listed files it matched. */
function pathMatches(
  journeys: readonly Journey[],
  files: readonly string[],
): PathMatch[] {
  return journeys.flatMap((j) =>
    j.paths.map((path) => ({
      journey: j.id,
      path,
      files: files.filter((f) => matchesAny(f, [path])).length,
    })),
  );
}

/** Placements the report calls out: path overlaps (S1), unknown levels (S3). */
function placementNotes(
  placements: readonly Placement[],
): Pick<CoverageMap, 'overlaps' | 'unrecognisedLevels'> {
  return {
    overlaps: placements
      .filter((p) => p.overlappingPaths === true)
      .map((p) => ({ file: p.file, journeys: p.journeys })),
    unrecognisedLevels: placements.flatMap((p) =>
      p.unknownLevels === undefined
        ? []
        : [{ file: p.file, levels: p.unknownLevels }],
    ),
  };
}

/** The first `ignore` rule whose glob matches the directory `id`. */
function ignoredBy(
  id: string,
  rules: readonly IgnoreRule[],
): IgnoreRule | null {
  return rules.find((r) => matchesAny(id, [r.path])) ?? null;
}

/**
 * The ignore rule of the deepest deployable or unclassified row holding
 * `file`, or null when that row is not ignored (or none holds it). A test
 * the map could not place inside an ignored fixture app is ignored with it,
 * not reported as unplaced (N5).
 */
function ignoredHolder(
  file: string,
  rows: readonly IgnoreRow[],
): IgnoreRule | null {
  const depth = (id: string): number => (id === '.' ? 0 : id.split('/').length);
  let best: IgnoreRow | null = null;
  for (const r of rows) {
    if (r.id !== '.' && !file.startsWith(`${r.id}/`)) continue;
    if (best === null || depth(r.id) > depth(best.id)) best = r;
  }
  return best?.ignored ?? null;
}

function owned(
  files: readonly string[],
  deployables: readonly Deployable[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of files) {
    const o = ownerOf(f, deployables);
    if (o === null) continue;
    const list = out.get(o.id);
    const rel = relativeTo(o.id, f);
    if (list) list.push(rel);
    else out.set(o.id, [rel]);
  }
  return out;
}

function isMapped(
  d: Deployable,
  journeys: readonly Journey[],
  placements: readonly Placement[],
  all: readonly Deployable[],
): boolean {
  if (journeys.some((j) => j.excluded === null && j.deployables.includes(d.id)))
    return true;
  return placements.some((p) => ownerOf(p.file, all)?.id === d.id);
}
