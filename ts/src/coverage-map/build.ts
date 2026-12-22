/**
 * Everything `canary coverage-map report` reads, from one root. Validation
 * errors (manifest, templates, runs, journeys) are returned together,
 * never thrown, so the CLI names every one at once. A missing root is the
 * one thing thrown: an empty map from it would read as a zero-denominator
 * result, not as "nothing was read".
 *
 * Layout: `inputs/` reads the root (tree, markers-based discovery,
 * endpoints, manifest, templates, runs, the merged journeys); this
 * directory places and grades tests into the map; `report/` counts and
 * prints it.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';

import { readTextOrNull } from '../core/fs-glob.js';
import { discover } from './inputs/discover.js';
import { CORE_FINDERS } from './inputs/endpoints.js';
import {
  directoryPaths,
  mergeJourneys,
  unknownDeployables,
} from './inputs/journeys.js';
import { buildMap, type CoverageMap } from './map.js';
import { loadManifest } from './inputs/manifest.js';
import { loadMarkers } from './markers.js';
import { readRuns, suiteFeatures } from './inputs/runs.js';
import {
  loadTemplates,
  resolveExtends,
  type TemplateError,
} from './inputs/templates.js';
import { listTreeFiles, type GitRunner } from './inputs/tree.js';
import type { RunCounts } from './types.js';

export interface BuildOptions {
  /** Manifest path: relative to the root, or absolute. */
  config?: string;
  /** canary.run/1 files, absolute or relative to the root. */
  runs?: readonly string[];
  git?: GitRunner;
}

export type BuildResult =
  | { map: CoverageMap; errors: []; warnings: string[]; runs: RunCounts }
  | { map: null; errors: string[] };

/**
 * An invalid template fails the report only when the manifest extends it.
 * One nothing extends cannot change any journey, so it is a warning (it is
 * also dropped from suggestions). Matched on the error's template id.
 */
function splitTemplateErrors(
  errors: readonly TemplateError[],
  extended: readonly string[],
): { fatal: string[]; warnings: string[] } {
  const ids = new Set(extended);
  const fatal: string[] = [];
  const warnings: string[] = [];
  for (const { id, error } of errors) {
    if (ids.has(id)) fatal.push(error);
    else warnings.push(`${error} (not extended, so skipped)`);
  }
  return { fatal, warnings };
}

/** Thrown by `buildFromRoot` when `root` is not an existing directory. */
export class MissingRootError extends Error {
  constructor(readonly root: string) {
    super(`coverage-map: root does not exist or is not a directory: ${root}`);
    this.name = 'MissingRootError';
  }
}

export function buildFromRoot(
  root: string,
  opts: BuildOptions = {},
): BuildResult {
  if (statSync(root, { throwIfNoEntry: false })?.isDirectory() !== true)
    throw new MissingRootError(root);
  const manifest = loadManifest(root, opts.config);
  const templates = loadTemplates(root);
  const runs = readRuns(root, opts.runs ?? []);
  const extended = manifest.manifest?.extends ?? [];
  const ext = resolveExtends(extended, templates.templates);
  const merged = mergeJourneys({
    extended: ext.used,
    manifest: manifest.manifest,
    features: suiteFeatures(runs.results),
  });
  const tree = listTreeFiles(root, opts.git);
  const read = (rel: string): string | null => readTextOrNull(join(root, rel));
  const discovery = discover(tree.files, loadMarkers(), read);
  const templateErrors = splitTemplateErrors(templates.errors, extended);
  const errors = [
    ...manifest.errors,
    ...templateErrors.fatal,
    ...runs.errors,
    ...ext.errors,
    ...merged.errors,
    ...unknownDeployables(
      merged.journeys,
      discovery.deployables.map((d) => d.id),
      manifest.manifest?.path ?? '',
    ),
    ...directoryPaths(
      merged.journeys,
      tree.files,
      manifest.manifest?.path ?? '',
    ),
  ];
  if (errors.length > 0) return { map: null, errors };
  const map = buildMap({
    files: tree.files,
    gitignore: tree.gitignore,
    skippedTracked: tree.skippedTracked,
    discovery,
    journeys: merged.journeys,
    results: runs.results,
    templates: templates.templates,
    extended,
    finders: CORE_FINDERS,
    read,
    ignore: manifest.manifest?.ignore ?? [],
  });
  return {
    map,
    errors: [],
    warnings: [...templateErrors.warnings, ...runs.warnings],
    runs: { runs: runs.runs, results: runs.results.length },
  };
}
