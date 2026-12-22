/**
 * `canary.run/1` files as a journey source (wildcat D7, ADR 0052): a
 * result's `features` names its journeys, and its level (the result's,
 * else the run's) names its depth. Absent `features` (null) and
 * `features: []` stay different: the suite said nothing, or said "none".
 * P1 reads only what placement needs; P2 grades results.
 */
import { posix, resolve } from 'node:path';

import { parseJsonOrNull, readTextOrNull } from '../../core/fs-glob.js';
import { normalizePath } from '../../core/stored-paths.js';
import { isObj } from '../json.js';
import type { Unplaced } from '../types.js';

export interface RunResult {
  file: string;
  title: string;
  features: string[] | null;
  level: string | null;
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

/**
 * `paths` are absolute or relative to `root`; errors name them as given.
 * `results: null` (not carried) and a result with no `file` are errors, not
 * silent no-ops: either would read as "the suite named no features".
 * A result file that escapes the root (`../x`) is kept, so the map lists
 * it as not in the tree, and a warning says why. `runs` counts the run
 * files read; a run with `results: []` is counted and warned about, so a
 * run that named nothing is told apart from one that was never read.
 */
export function readRuns(
  root: string,
  paths: readonly string[],
): {
  results: RunResult[];
  errors: string[];
  warnings: string[];
  runs: number;
} {
  let runs = 0;
  const results: RunResult[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const p of paths) {
    const raw = parseJsonOrNull(readTextOrNull(resolve(root, p)));
    if (!isObj(raw) || raw.contract !== 'canary.run/1') {
      errors.push(`${p}: not a canary.run/1 file`);
      continue;
    }
    if (!Array.isArray(raw.results)) {
      const was = raw.results === null ? 'null' : 'missing';
      errors.push(
        `${p}: results is ${was}; a coverage map needs the results array`,
      );
      continue;
    }
    runs += 1;
    if (raw.results.length === 0) {
      warnings.push(
        `${p}: results is []; the run contributed 0 results to the map`,
      );
      continue;
    }
    const runLevel = isObj(raw.run) ? text(raw.run.level) : null;
    const fileless: number[] = [];
    const escaping: string[] = [];
    raw.results.forEach((r: unknown, i) => {
      const res = result(r, runLevel);
      if (res === null) return void fileless.push(i);
      if (escapesRoot(res.file)) escaping.push(`results[${i}] ${res.file}`);
      results.push(res);
    });
    if (fileless.length > 0) {
      const at = fileless.map((i) => `results[${i}]`).join(', ');
      errors.push(`${p}: ${fileless.length} result(s) without a file (${at})`);
    }
    if (escaping.length > 0) {
      warnings.push(
        `${p}: ${escaping.length} result file(s) escape the root (${escaping.join(', ')}); reported as not in the tree`,
      );
    }
  }
  return { results, errors, warnings, runs };
}

/**
 * Backslashes and a leading `./` (normalizePath), then `a/../b` and mid-path
 * `./` collapsed, so the result joins the tree's own spelling of the file.
 */
const resultPath = (file: string): string =>
  file === '' ? '' : posix.normalize(normalizePath(file));

const escapesRoot = (file: string): boolean =>
  file === '..' || file.startsWith('../');

function result(r: unknown, runLevel: string | null): RunResult | null {
  if (!isObj(r)) return null;
  const file = text(typeof r.file === 'string' ? resultPath(r.file) : null);
  if (file === null) return null;
  const features = Array.isArray(r.features)
    ? r.features.filter((f): f is string => typeof f === 'string' && f !== '')
    : null;
  return {
    file,
    title: text(r.title) ?? '',
    features,
    level: text(r.level) ?? runLevel,
  };
}

/** Every feature any result names, once, sorted. */
export function suiteFeatures(results: readonly RunResult[]): string[] {
  return [...new Set(results.flatMap((r) => r.features ?? []))].sort();
}

/** Results by the file they name, in input order. */
export function resultsByFile(
  results: readonly RunResult[],
): Map<string, RunResult[]> {
  const out = new Map<string, RunResult[]>();
  for (const r of results) {
    const list = out.get(r.file);
    if (list) list.push(r);
    else out.set(r.file, [r]);
  }
  return out;
}

/** Results naming a file that is not in the tree: unplaced, never dropped. */
export function notInTree(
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
