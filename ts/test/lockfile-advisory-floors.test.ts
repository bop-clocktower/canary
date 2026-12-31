// Advisory floors for transitive dependencies held up by `overrides` in
// ts/package.json and npm/package.json (agents/skills has its own copy of this
// test). An override is invisible once it works, so a dependency
// bump that drops it would quietly reinstall the vulnerable version; this
// reads the committed lockfile so the regression shows up offline, in the
// normal test run, rather than only in `npm audit` (#1707).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface LockPackage {
  version?: string;
}

/** The packages of the lockfile in `dir`, relative to the repo root. */
function lockPackages(dir: string): Record<string, LockPackage> {
  const file = join(__dirname, '..', '..', dir, 'package-lock.json');
  return (
    JSON.parse(readFileSync(file, 'utf8')) as {
      packages: Record<string, LockPackage>;
    }
  ).packages;
}

/** Every resolved version of `name` in the lockfile, keyed by install path. */
function resolved(
  packages: Record<string, LockPackage>,
  name: string,
): Array<[string, string]> {
  return Object.entries(packages)
    .filter(([path]) => path.endsWith(`node_modules/${name}`))
    .map(([path, pkg]) => [path, pkg.version ?? 'unknown']);
}

/** True when `v` is at least `floor` (both bare X.Y.Z). */
function atLeast(v: string, floor: string): boolean {
  const a = v.split('.').map(Number);
  const b = floor.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

describe('lockfile advisory floors', () => {
  it('ranks versions numerically', () => {
    expect(atLeast('11.0.1', '11.0.1')).toBe(true);
    expect(atLeast('10.2.6', '11.0.1')).toBe(false);
    expect(atLeast('11.0.10', '11.0.9')).toBe(true);
  });

  // Each floor is the highest patched release among the advisories that apply:
  // - minimatch: GHSA-p9q2-3w37-w9wr (11.0.25). Older ones: GHSA-g3hv-75wg-m249
  //   (#1707), GHSA-cf2h-pxjq-68xw and GHSA-c859-jr93-m5j4 (#1810),
  //   GHSA-3924-r96c-gp9w (#1854).
  // - glob: GHSA-w4g8-mp59-hhc3 (15.0.14). Older ones: GHSA-ph72-6qx5-m2gq,
  //   GHSA-qxr8-q827-836c (#2143).
  // - qs: #1706.
  it.each([
    ['ts', 'minimatch', '11.0.25'],
    ['ts', 'qs', '6.16.1'],
    ['npm', 'minimatch', '11.0.25'],
    ['npm', 'glob', '15.0.14'],
  ])('%s resolves every %s at or above %s', (dir, name, floor) => {
    const found = resolved(lockPackages(dir), name);
    // A zero denominator would pass vacuously.
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter(([, v]) => !atLeast(v, floor))).toEqual([]);
  });
});
