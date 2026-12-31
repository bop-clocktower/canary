/**
 * Which findings in a changed file were already there where the change starts,
 * so editing a test file with an old finding in it doesn't fail on that one.
 *
 * The whole base tree is unpacked to a temporary folder, so imports and path
 * aliases resolve the way they did then. Only the changed files that have a
 * finding are scanned again, by the same detector.
 */

import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Changes } from './changes.js';
import type { Detector, DetectorFinding } from './types.js';

export interface BaseTree {
  /** The base copy of `file`, or null when it had none. Throws if unpacking failed. */
  copyOf(file: string): string | null;
  close(): void;
}

/** The base tree, unpacked the first time it is asked for. */
export function baseTree(changes: Changes): BaseTree {
  let dir: string | null = null;
  let tree: string | null = null;
  // Unpacked once: a failure is kept, so later detectors don't try again.
  const open = (): string => {
    if (dir === null) {
      dir = realpathSync(mkdtempSync(join(tmpdir(), 'canary-check-base-')));
      if (changes.unpackBase(dir)) tree = join(dir, 'tree');
    }
    if (tree === null) {
      throw new Error('git could not give the files at the base');
    }
    return tree;
  };
  return {
    copyOf(file) {
      const path = changes.fromTop(file);
      if (path === null) return null;
      const copy = join(open(), path);
      return existsSync(copy) ? copy : null;
    },
    close() {
      if (dir !== null) rmSync(dir, { recursive: true, force: true });
    },
  };
}

const key = (f: DetectorFinding): string => JSON.stringify([f.rule, f.anchor]);

/**
 * For each finding, whether the base copy of its file has the same one. Each
 * base finding answers for one finding only, so a second copy counts as new.
 * A finding is known by its rule and anchor, never its line.
 */
export function alreadyThere(
  detector: Detector,
  findings: DetectorFinding[],
  base: BaseTree,
): boolean[] {
  const left = new Map<string, Map<string, number>>();
  const countsFor = (file: string): Map<string, number> => {
    const known = left.get(file);
    if (known) return known;
    const counts = new Map<string, number>();
    const copy = base.copyOf(file);
    if (copy !== null) {
      const result = detector.run(copy, null);
      if (result.error) throw new Error(result.error);
      for (const f of result.findings) {
        counts.set(key(f), (counts.get(key(f)) ?? 0) + 1);
      }
    }
    left.set(file, counts);
    return counts;
  };
  return findings.map((f) => {
    const counts = countsFor(f.file);
    const n = counts.get(key(f)) ?? 0;
    if (n > 0) counts.set(key(f), n - 1);
    return n > 0;
  });
}
