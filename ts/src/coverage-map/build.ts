/**
 * Everything `canary coverage-map report` reads, from one root. Validation
 * errors (manifest, templates, runs, journeys) are returned together,
 * never thrown, so the CLI names every one at once. A missing root is the
 * one thing thrown: an empty map from it would read as a zero-denominator
 * result, not as "nothing was read".
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';

import { readTextOrNull } from '../core/fs-glob.js';
import { discover } from './discover.js';
import { CORE_FINDERS } from './endpoints.js';
import { mergeJourneys, unknownDeployables } from './journeys.js';
import { buildMap, type CoverageMap } from './map.js';
import { loadManifest } from './manifest.js';
import { loadMarkers } from './markers.js';
import { readRuns, suiteFeatures } from './runs.js';
import { loadTemplates, resolveExtends } from './templates.js';
import { listTreeFiles, type GitRunner } from './tree.js';

export interface BuildOptions {
  /** Manifest path: relative to the root, or absolute. */
  config?: string;
  /** canary.run/1 files, absolute or relative to the root. */
  runs?: readonly string[];
  git?: GitRunner;
}

export type BuildResult =
  { map: CoverageMap; errors: [] } | { map: null; errors: string[] };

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
  const errors = [
    ...manifest.errors,
    ...templates.errors,
    ...runs.errors,
    ...ext.errors,
    ...merged.errors,
    ...unknownDeployables(
      merged.journeys,
      discovery.deployables.map((d) => d.id),
      manifest.manifest?.path ?? '',
    ),
  ];
  if (errors.length > 0) return { map: null, errors };
  const map = buildMap({
    files: tree.files,
    gitignore: tree.gitignore,
    discovery,
    journeys: merged.journeys,
    results: runs.results,
    templates: templates.templates,
    extended,
    finders: CORE_FINDERS,
    read,
  });
  return { map, errors: [] };
}
