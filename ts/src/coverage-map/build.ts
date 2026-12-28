/**
 * Everything `canary coverage-map report` reads, from one root. Validation
 * errors (manifest, templates, runs, journeys) are returned together,
 * never thrown, so the CLI names every one at once. A missing root is the
 * one thing thrown: an empty map from it would read as a zero-denominator
 * result, not as "nothing was read".
 *
 * P2 grades the map: result rows (`--runs`, `--results`, the history
 * store), CI wiring and manifest waivers feed `gradeMap` (grading/).
 *
 * Layout: `inputs/` reads the root (tree, markers-based discovery,
 * endpoints, manifest, templates, runs, the merged journeys); this
 * directory places and grades tests into the map; `results/` reads result
 * rows; `ci/` reads the `wired` level; `grading/` sets cell states and the
 * headline; `report/` counts and prints it.
 */
import { join, resolve } from 'node:path';

import { readTextOrNull } from '../core/fs-glob.js';
import { wireFiles } from './ci/wired.js';
import { gradeMap } from './grading/grade-map.js';
import { discover } from './inputs/discover.js';
import { CORE_FINDERS } from './inputs/endpoints.js';
import {
  directoryPaths,
  mergeJourneys,
  unknownDeployables,
} from './inputs/journeys.js';
import { buildMap } from './map.js';
import { loadManifest } from './inputs/manifest.js';
import { loadMarkers } from './markers.js';
import { readRuns, suiteFeatures } from './inputs/runs.js';
import {
  loadTemplates,
  resolveExtends,
  type TemplateError,
} from './inputs/templates.js';
import {
  headCommit,
  isDirectory,
  listTreeFiles,
  rootPrefix,
  type GitRunner,
} from './inputs/tree.js';
import { waiverErrors, windows } from './inputs/waivers.js';
import { DEFAULT_HISTORY, collectResults } from './results/collect.js';
import { checkLabels } from './results/mock-check.js';

export interface BuildOptions {
  /** Manifest path: relative to the root, or absolute. */
  config?: string;
  /** canary.run/1 files, absolute or relative to the root. */
  runs?: readonly string[];
  /** Vitest/Playwright JSON or JUnit XML reports, absolute or relative to the root. */
  results?: readonly string[];
  /** A history store to read instead of the default one. */
  history?: string;
  /** When each window is measured back from (ms); default now. */
  nowMs?: number;
  /** Names a result source outside the root; default the process's. */
  cwd?: string;
  git?: GitRunner;
}

type GradedMap = ReturnType<typeof gradeMap>;
type RunCounts = GradedMap['runs'];

export type BuildResult =
  | { map: GradedMap; errors: []; warnings: string[]; runs: RunCounts }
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

/** Everything read from the root, before any verdict. */
function readInputs(root: string, opts: BuildOptions) {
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
  return {
    manifest,
    templates,
    runs,
    extended,
    ext,
    merged,
    tree,
    read,
    discovery,
  };
}

type Inputs = ReturnType<typeof readInputs>;
type Declared = Pick<
  NonNullable<ReturnType<typeof loadManifest>['manifest']>,
  'path' | 'ignore' | 'waivers' | 'window'
>;

/**
 * No manifest reads as an empty one. One `??` here instead of one per
 * field keeps each function under the complexity budget (`??` and `?.`
 * count).
 */
const NO_MANIFEST: Declared = {
  path: '',
  ignore: [],
  waivers: [],
  window: {},
};

function errorsOf(i: Inputs, m: Declared): string[] {
  const deployables = i.discovery.deployables.map((d) => d.id);
  return [
    ...i.manifest.errors,
    ...splitTemplateErrors(i.templates.errors, i.extended).fatal,
    ...i.runs.errors,
    ...i.ext.errors,
    ...i.merged.errors,
    ...unknownDeployables(i.merged.journeys, deployables, m.path),
    ...directoryPaths(i.merged.journeys, i.tree.files, m.path),
    ...waiverErrors(m.waivers, i.merged.journeys, m.path),
  ];
}

export function buildFromRoot(
  root: string,
  opts: BuildOptions = {},
): BuildResult {
  if (!isDirectory(root)) throw new MissingRootError(root);
  const i = readInputs(root, opts);
  const m = i.manifest.manifest ?? NO_MANIFEST;
  const errors = errorsOf(i, m);
  if (errors.length > 0) return { map: null, errors };
  const map = buildMap({
    files: i.tree.files,
    gitignore: i.tree.gitignore,
    skippedTracked: i.tree.skippedTracked,
    discovery: i.discovery,
    journeys: i.merged.journeys,
    results: i.runs.results,
    templates: i.templates.templates,
    extended: i.extended,
    finders: CORE_FINDERS,
    read: i.read,
    ignore: m.ignore,
  });
  const runs = { runs: i.runs.runs, results: i.runs.results.length };
  const warnings = splitTemplateErrors(i.templates.errors, i.extended).warnings;
  const tests = [...new Set(map.placements.map((p) => p.file))];
  return {
    map: gradeMap(map, gradeInputs({ root, opts, i, m, tests, runs })),
    errors: [],
    warnings: [...warnings, ...i.runs.warnings],
    runs,
  };
}

interface GradeSource {
  root: string;
  opts: BuildOptions;
  i: Inputs;
  m: Declared;
  /** Placed test files: the only files `wired` is computed for. */
  tests: string[];
  runs: RunCounts;
}

function gradeInputs({ root, opts, i, m, tests, runs }: GradeSource) {
  const history = opts.history ?? DEFAULT_HISTORY;
  const collected = collectResults({
    root,
    results: (opts.results ?? []).map((p) => resolve(root, p)),
    history: {
      path: resolve(root, history),
      named: opts.history !== undefined,
      prefix: rootPrefix(root, opts.git),
    },
    runs: i.runs.results,
    cwd: opts.cwd ?? process.cwd(),
  });
  const { rows, labels } = checkLabels(collected.rows, i.read);
  return {
    results: { ...collected, rows },
    labels,
    wiring: wireFiles(tests, i.tree.files, i.read),
    waivers: m.waivers,
    windows: windows(m.window),
    nowMs: opts.nowMs ?? Date.now(),
    commit: headCommit(root, opts.git),
    runs,
  };
}
