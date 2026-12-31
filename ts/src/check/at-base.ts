/**
 * Which findings in a changed file were already there where the change starts,
 * so editing a test file with an old finding in it doesn't fail on that one.
 *
 * The base tree is laid out in a temporary folder with the alias configs and
 * an empty file for everything else, so imports and path aliases resolve the
 * way they did then. Only the changed files that have a finding get their
 * base text, and are scanned again by the same detector.
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { scratchDir, type Added, type Changes } from './changes.js';
import type { Detector, DetectorFinding } from './types.js';

export interface BaseTree {
  /** The base copy of `file`, or null when it had none. Throws if git failed. */
  copyOf(file: string): string | null;
  /** The lines the change added to `file`, or null if unknown. */
  addedLines(file: string): Added | null;
  close(): void;
}

/** The base tree, laid out the first time it is asked for. */
export function baseTree(changes: Changes): BaseTree {
  let dir: string | null = null;
  let tree: string | null = null;
  // Laid out once: a failure is kept, so later detectors don't try again.
  const open = (): string => {
    if (dir === null) {
      dir = scratchDir('canary-check-base-');
      const folder = join(dir, 'tree');
      mkdirSync(folder);
      if (changes.sketchBase(folder)) tree = folder;
    }
    if (tree === null) {
      throw new Error('git could not give the files at the base');
    }
    return tree;
  };
  const filled = new Set<string>();
  return {
    copyOf(file) {
      const path = changes.fromTop(file);
      if (path === null) return null;
      const copy = join(open(), path);
      if (!existsSync(copy)) return null;
      if (!filled.has(copy)) {
        const text = changes.baseText(path);
        if (text === null) throw new Error(`git could not read ${path}`);
        writeFileSync(copy, text);
        filled.add(copy);
      }
      return copy;
    },
    addedLines: (file) => changes.addedLines(file),
    close() {
      if (dir !== null) rmSync(dir, { recursive: true, force: true });
    },
  };
}

const key = (f: DetectorFinding): string => JSON.stringify([f.rule, f.anchor]);

/**
 * How many of each finding the base `copy` of a file can answer for. `written`
 * holds the lines the change added, `here` the count the file has now.
 */
function answerable(
  detector: Detector,
  copy: string,
  written: string[],
  here: (key: string) => number,
): Map<string, number> {
  const result = detector.run(copy, null);
  if (result.error) throw new Error(result.error);
  const counts = new Map<string, number>();
  const anchors = new Map<string, string>();
  for (const f of result.findings) {
    counts.set(key(f), (counts.get(key(f)) ?? 0) + 1);
    anchors.set(key(f), f.anchor);
  }
  for (const [k, anchor] of anchors) {
    const holding = written.filter((l) => l.includes(anchor)).length;
    const untouched = here(k) - holding;
    counts.set(k, Math.max(0, Math.min(counts.get(k) ?? 0, untouched)));
  }
  return counts;
}

/**
 * For each finding, whether the base copy of its file has the same one. A
 * finding is known there by its rule and anchor, never its line, and each
 * base finding answers for one finding only, so a second copy counts as new.
 * A finding on a line the change added is new whatever the base had.
 *
 * Of the findings that share a rule and anchor, each line the change added
 * holding that anchor means one fewer can be old. Without that, an old test
 * fixed and a new one written under its name would pass on the old one's
 * finding. The cost: a test moved within its file, or a new test given an old
 * one's name, makes that old finding count as new.
 */
export function alreadyThere(
  detector: Detector,
  findings: DetectorFinding[],
  base: BaseTree,
): boolean[] {
  const here = new Map<string, number>();
  for (const f of findings) {
    const k = `${f.file}\0${key(f)}`;
    here.set(k, (here.get(k) ?? 0) + 1);
  }
  const left = new Map<string, Map<string, number>>();
  const countsFor = (file: string): Map<string, number> => {
    const known = left.get(file);
    if (known) return known;
    const added = base.addedLines(file);
    const copy = added === null ? null : base.copyOf(file);
    const counts =
      copy === null || added === null
        ? new Map<string, number>()
        : answerable(
            detector,
            copy,
            added.texts,
            (k) => here.get(`${file}\0${k}`) ?? 0,
          );
    lines.set(file, added);
    left.set(file, counts);
    return counts;
  };
  const lines = new Map<string, Added | null>();
  return findings.map((f) => {
    const counts = countsFor(f.file);
    if (lines.get(f.file)?.at.has(f.line) !== false) return false;
    const n = counts.get(key(f)) ?? 0;
    if (n > 0) counts.set(key(f), n - 1);
    return n > 0;
  });
}
