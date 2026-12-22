/**
 * Assemble the P1 map at the `files` static level: deployables (mapped,
 * unmapped, or exempt `package`), journeys x depths cells, endpoints,
 * unplaced items and template suggestions.
 */
import { placeFile } from './attribute.js';
import { isTestEvidence, runnerDepths } from './depth.js';
import { ownerOf, relativeTo, type Discovery } from './discover.js';
import { runFinders, type EndpointFinder } from './endpoints.js';
import { matchesAny } from './glob.js';
import { gradeCells, type Cell } from './grade.js';
import type { IgnoreRule } from './manifest.js';
import type { RunResult } from './runs.js';
import {
  suggestTemplates,
  type Suggestion,
  type Template,
} from './templates.js';
import type { SkippedTracked } from './tree.js';
import type {
  Deployable,
  Depth,
  Endpoint,
  FinderFailure,
  Journey,
  Placement,
  ReadFile,
  Unclassified,
  Unplaced,
} from './types.js';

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

export interface CoverageMap {
  gitignore: boolean;
  files: number;
  /** Tracked files left out of `files` in dependency directories (N1). */
  skippedTracked: SkippedTracked[];
  testFiles: number;
  journeys: JourneyRow[];
  deployables: DeployableRow[];
  unclassified: UnclassifiedRow[];
  endpoints: Endpoint[];
  finderFailures: FinderFailure[];
  placements: Placement[];
  unplaced: Unplaced[];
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
  const results = byFile(inp.results);
  const tests = inp.files.filter((f) => isTestEvidence(f) || results.has(f));
  const ctx = { journeys: inp.journeys, deployables, results };
  const placements: Placement[] = [];
  const unplaced: Unplaced[] = [];
  for (const file of tests) {
    const p = placeFile(file, runnerDepths(file, inp.read(file)), ctx);
    if ('reason' in p) unplaced.push(p);
    else placements.push(p);
  }
  unplaced.push(...missing(inp.results, new Set(inp.files)));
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
      cells: gradeCells(j, placements),
    })),
    deployables: deployables.map((d) => ({
      ...d,
      mapped: isMapped(d, inp.journeys, placements, deployables),
      exempt: d.kind === 'package',
      ignored: ignoredBy(d.id, inp.ignore),
    })),
    unclassified: unclassified.map((u) => ({
      ...u,
      ignored: ignoredBy(u.id, inp.ignore),
    })),
    endpoints: found.endpoints,
    finderFailures: found.failures,
    placements,
    unplaced,
    overlaps: placements
      .filter((p) => p.overlappingPaths === true)
      .map((p) => ({ file: p.file, journeys: p.journeys })),
    unrecognisedLevels: placements.flatMap((p) =>
      p.unknownLevels === undefined
        ? []
        : [{ file: p.file, levels: p.unknownLevels }],
    ),
    suggestions: suggestTemplates(deployables, inp.templates, inp.extended),
  };
}

/** The first `ignore` rule whose glob matches the directory `id`. */
function ignoredBy(
  id: string,
  rules: readonly IgnoreRule[] = [],
): IgnoreRule | null {
  return rules.find((r) => matchesAny(id, [r.path])) ?? null;
}

function byFile(results: readonly RunResult[]): Map<string, RunResult[]> {
  const out = new Map<string, RunResult[]>();
  for (const r of results) {
    const list = out.get(r.file);
    if (list) list.push(r);
    else out.set(r.file, [r]);
  }
  return out;
}

/** Results naming a file that is not in the tree: unplaced, never dropped. */
function missing(
  results: readonly RunResult[],
  files: ReadonlySet<string>,
): Unplaced[] {
  const seen = new Set<string>();
  const out: Unplaced[] = [];
  for (const r of results) {
    const key = `${r.file}\u0000${r.title}`;
    if (files.has(r.file) || seen.has(key)) continue;
    seen.add(key);
    out.push({ file: r.file, title: r.title, reason: 'not-in-tree' });
  }
  return out;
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
