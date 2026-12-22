/**
 * coverage-map (wildcat) vocabulary. Spec: docs/changes/wildcat/proposal.md.
 *
 * Depth ids are shared with test-case catalogs and QA dashboards (D2), so
 * other tools read them: never rename one. Device and environment are tags
 * on a result, never depths.
 */

export const DEPTHS = [
  'unit',
  'api',
  'ui_e2e',
  'manual',
  'perf',
  'a11y',
] as const;
export type Depth = (typeof DEPTHS)[number];

/** "Does it work?" and "member experience" (D2). */
export const DEPTH_GROUPS = {
  works: ['unit', 'api', 'ui_e2e', 'manual'],
  experience: ['perf', 'a11y'],
} as const satisfies Record<string, readonly Depth[]>;

/** The depths a journey declared `ui: false` reads as `na` (D4). */
export const UI_DEPTHS: ReadonlySet<Depth> = new Set<Depth>(['ui_e2e', 'a11y']);

/** True when `depth` is graded for a journey with this `ui` flag. */
export function applies(depth: Depth, ui: boolean): boolean {
  return ui || !UI_DEPTHS.has(depth);
}

/**
 * Order is precedence: a directory matching two kinds takes the earlier.
 * `cli` is a `package.json` with `bin`: a shipped command, so it must be
 * mapped. `package` is last: any other `package.json` (or pyproject/go.mod)
 * with no app marker, listed but exempt.
 */
export const DEPLOYABLE_KINDS = [
  'web',
  'mobile',
  'mfe',
  'service',
  'cms',
  'cli',
  'package',
] as const;
export type DeployableKind = (typeof DEPLOYABLE_KINDS)[number];

/** Reads a repo-relative file; null when absent or unreadable. */
export type ReadFile = (rel: string) => string | null;

export interface Deployable {
  /** Repo-relative directory with `/` separators; `.` for the root. */
  id: string;
  kind: DeployableKind;
  /** Marker files that classified it, relative to `id`. */
  markers: string[];
}

/**
 * A directory only a `yieldsToEnclosing` rule classified (a stub
 * package.json) inside a firmer deployable: part of `into`, listed and
 * counted so it never drops silently (T1).
 */
export interface Folded {
  id: string;
  /** The deepest enclosing deployable, which owns its files. */
  into: string;
}

/** A directory whose only markers no kind rule recognised. */
export interface Unclassified {
  id: string;
  markers: string[];
}

export type JourneySource = 'template' | 'manifest' | 'suite';

export interface Journey {
  id: string;
  name: string;
  ui: boolean;
  deployables: string[];
  /** Globs of the code (and tests) the journey covers. */
  paths: string[];
  sources: JourneySource[];
  /** Template id (`acme:member-app`) when the journey came from `extends`. */
  template: string | null;
  /** Named by a test but declared nowhere. */
  undeclared: boolean;
  /** Set when a template journey is dropped through `notApplicable`. */
  excluded: { reason: string; issue: string } | null;
}

export interface Placement {
  file: string;
  journeys: string[];
  depths: Depth[];
  tags: string[];
  /** Set when more than one journey's `paths` matched (each is credited). */
  overlappingPaths?: true;
  /**
   * Suite levels no alias maps, on a file placed at its other (known)
   * levels. Shown and counted, never dropped (S3).
   */
  unknownLevels?: string[];
}

export type UnplacedReason =
  | 'no-journey'
  | 'no-depth'
  | 'ambiguous-deployable'
  | 'not-in-tree'
  | 'unknown-level';

export interface Unplaced {
  file: string;
  reason: UnplacedReason;
  title?: string;
  /**
   * The unrecognised suite level(s), comma-joined, for `unknown-level`: a
   * file whose stated levels are all unknown.
   */
  level?: string;
}

export interface Endpoint {
  deployable: string;
  method: string;
  path: string;
  /** Repo-relative file the endpoint was read from. */
  source: string;
  finder: string;
}

export interface FinderFailure {
  deployable: string;
  finder: string;
  error: string;
}

/** Run files read and the results they carried (the `--runs` denominator). */
export interface RunCounts {
  runs: number;
  results: number;
}
