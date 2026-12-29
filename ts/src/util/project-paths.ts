/**
 * Where canary keeps its config and findings in a project.
 *
 * Harness is optional. A repo that uses it keeps `harness.config.json` and
 * `.harness/analyses`, so its readers see no change. Any other repo gets
 * canary's own `canary.config.json` and `.canary/analyses`.
 *
 * The config sits at the root, not in `.canary/`, because `canary setup` adds
 * `.canary/` to `.gitignore`: a config in there would never reach CI, and a
 * hard gate would go soft without a word.
 */
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const HARNESS_CONFIG = 'harness.config.json';
const CANARY_DIR = '.canary';

/** Canary's own config, unless `harness.config.json` is the only one there. */
export function defaultConfigPath(root = ''): string {
  const own = join(root, 'canary.config.json');
  const harness = join(root, HARNESS_CONFIG);
  return !existsSync(own) && existsSync(harness) ? harness : own;
}

/** Harness owns the top level of its file; canary's keys are nested there. */
export function isHarnessConfig(path: string): boolean {
  return basename(path) === HARNESS_CONFIG;
}

/**
 * The one rule for the findings folder, shared by its writer and readers.
 *
 * Either harness marker counts. Harness reads only `.harness/analyses`, so a
 * repo with its config but no folder yet must not have findings land elsewhere.
 */
export function defaultAnalysesDir(root: string): string {
  const harness =
    isDirectory(join(root, '.harness')) ||
    existsSync(join(root, HARNESS_CONFIG));
  return join(root, harness ? '.harness' : CANARY_DIR, 'analyses');
}

/**
 * Whether records can be written to `dir`. Its parent must exist, except
 * `.canary/`, which is ours to create.
 */
export function canHoldAnalyses(dir: string): boolean {
  const home = dirname(dir);
  return basename(home) === CANARY_DIR || isDirectory(home);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
