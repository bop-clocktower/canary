/**
 * Which critical journeys a change needs. When canary can't tell, all of
 * them: a file it can't place is never a reason to skip one.
 */
import { isTestSetup } from '../check/changes.js';
import { matchesAny } from '../coverage-map/glob.js';
import type { Journey } from './config.js';

/** Why every critical journey is needed. */
export type WhyAll = 'no-base' | 'setup' | 'unclaimed';

export type Why = WhyAll | 'changed' | 'no-paths' | 'not-affected';

export interface Choice {
  journey: Journey;
  needed: boolean;
  why: Why;
  /** The changed files that decided it. */
  files: string[];
}

export interface Change {
  /**
   * Relative to the config's root; one outside it starts with `../`. A
   * submodule ends with `/`: git says that it moved, not which files did.
   */
  files: readonly string[];
  /** The config and every file it points to, in the base or the PR. */
  configFiles: readonly string[];
}

export interface Bar {
  journeys: readonly Journey[];
  critical: readonly Journey[];
  unrelated: readonly string[];
}

const all = (bar: Bar, why: WhyAll, files: string[]): Choice[] =>
  bar.critical.map((journey) => ({ journey, needed: true, why, files }));

/**
 * Whether `globs` cover all of `file`. They are about files under the root, so
 * one outside it matches none. A submodule counts by its own path, or when a
 * file at any depth in it would match.
 */
function claims(globs: readonly string[], file: string): boolean {
  if (file.startsWith('../')) return false;
  if (!file.endsWith('/')) return matchesAny(file, globs);
  return (
    matchesAny(file.slice(0, -1), globs) || matchesAny(`${file}a/a`, globs)
  );
}

/** Each folder a glob goes through: `src/pay/**` gives `src` and `src/pay`. */
const foldersOf = (glob: string): string[] => {
  const parts = glob.split('/');
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('/'));
};

/** Whether `globs` could match `file`, or something in it for a submodule. */
const touches = (globs: readonly string[], file: string): boolean =>
  claims(globs, file) ||
  (file.endsWith('/') && claims(globs.flatMap(foldersOf), file));

export function choose(bar: Bar, change: Change | null): Choice[] {
  if (change === null) return all(bar, 'no-base', []);

  const config = new Set(change.configFiles);
  const setup = change.files.filter((f) => config.has(f) || isTestSetup(f));
  if (setup.length > 0) return all(bar, 'setup', setup);

  const known = [
    ...bar.journeys.filter((j) => j.excluded === null).flatMap((j) => j.paths),
    ...bar.unrelated,
  ];
  const unclaimed = change.files.filter((f) => !claims(known, f));
  if (unclaimed.length > 0) return all(bar, 'unclaimed', unclaimed);

  return bar.critical.map((journey) => {
    if (journey.paths.length === 0) {
      return { journey, needed: true, why: 'no-paths', files: [] };
    }
    const files = change.files.filter((f) => touches(journey.paths, f));
    const needed = files.length > 0;
    return { journey, needed, why: needed ? 'changed' : 'not-affected', files };
  });
}
