/**
 * `canary.run/1` files as a journey source (wildcat D7, ADR 0052): a
 * result's `features` names its journeys, and its level (the result's,
 * else the run's) names its depth. Absent `features` (null) and
 * `features: []` stay different: the suite said nothing, or said "none".
 * Placement reads `features` and the level; grading (P2) also reads
 * `status` and the run's `started_at`.
 */
import { isAbsolute, posix, relative, resolve, sep } from 'node:path';

import { parseJsonOrNull, readTextOrNull } from '../../core/fs-glob.js';
import { labelOf, type LabelRead } from '../../core/ran-against.js';
import { normalizePath } from '../../core/stored-paths.js';
import { isObj } from '../json.js';
import type { Unplaced } from '../types.js';

export interface RunResult extends LabelRead {
  file: string;
  title: string;
  features: string[] | null;
  level: string | null;
  /** The result's canary.run/1 status, when it carries one (P2). */
  status?: string;
  /** The run's `started_at`, when it has one: when the result ran. */
  at?: string;
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

interface RunsRead {
  results: RunResult[];
  errors: string[];
  warnings: string[];
  runs: number;
}

/**
 * `paths` are absolute or relative to `root`; errors name them as given.
 * `results: null` (not carried) and a result with no `file` are errors, not
 * silent no-ops: either would read as "the suite named no features".
 * A result file that escapes the root (`../x`, or an absolute path outside
 * it) is kept, so the map lists it as not in the tree, and a warning says
 * why. An absolute path under the root is made relative (#1988). `runs`
 * counts the run files read; a run with `results: []` is counted and warned
 * about, so a run that named nothing is told apart from one that was never
 * read.
 */
export function readRuns(root: string, paths: readonly string[]): RunsRead {
  const out: RunsRead = { results: [], errors: [], warnings: [], runs: 0 };
  for (const p of paths) readRun(root, p, out);
  return out;
}

function readRun(root: string, p: string, out: RunsRead): void {
  const raw = parseJsonOrNull(readTextOrNull(resolve(root, p)));
  if (!isObj(raw) || raw.contract !== 'canary.run/1') {
    out.errors.push(`${p}: not a canary.run/1 file`);
    return;
  }
  if (!Array.isArray(raw.results)) {
    const was = raw.results === null ? 'null' : 'missing';
    out.errors.push(
      `${p}: results is ${was}; a coverage map needs the results array`,
    );
    return;
  }
  out.runs += 1;
  if (raw.results.length === 0) {
    out.warnings.push(
      `${p}: results is []; the run contributed 0 results to the map`,
    );
    return;
  }
  addResults(p, raw.results, runFacts(raw.run, root), out);
}

/** What every result of one run shares. */
interface RunFacts {
  root: string;
  level: string | null;
  at: string | null;
  /** The run's own label, as written (ADR 0057). */
  ranAgainst: unknown;
}

const runFacts = (run: unknown, root: string): RunFacts => ({
  root,
  level: isObj(run) ? text(run.level) : null,
  at: isObj(run) ? text(run.started_at) : null,
  ranAgainst: isObj(run) ? run.ran_against : undefined,
});

function addResults(
  p: string,
  results: readonly unknown[],
  facts: RunFacts,
  out: RunsRead,
): void {
  const fileless: number[] = [];
  const escaping: string[] = [];
  results.forEach((r: unknown, i) => {
    const res = result(r, facts);
    if (res === null) return void fileless.push(i);
    if (escapes(res.file)) escaping.push(`results[${i}] ${res.file}`);
    out.results.push(res);
  });
  if (fileless.length > 0) {
    const at = fileless.map((i) => `results[${i}]`).join(', ');
    out.errors.push(
      `${p}: ${fileless.length} result(s) without a file (${at})`,
    );
  }
  if (escaping.length > 0) {
    out.warnings.push(
      `${p}: ${escaping.length} result file(s) escape the root (${escaping.join(', ')}); reported as not in the tree`,
    );
  }
}

/**
 * Backslashes and a leading `./` (normalizePath), then `a/../b` and mid-path
 * `./` collapsed, so the result joins the tree's own spelling of the file.
 */
const resultPath = (file: string): string =>
  file === '' ? '' : posix.normalize(normalizePath(file));

const escapesRoot = (file: string): boolean =>
  file === '..' || file.startsWith('../');

/** Outside the root: `../x`, or an absolute path not under it. */
const escapes = (file: string): boolean =>
  escapesRoot(file) || isAbsolute(file);

/**
 * An absolute result path under the root becomes repo-relative, so it joins
 * the tree (#1988). One outside the root stays as written and is warned
 * about as escaping, never silently read as not in the tree.
 */
function underRoot(file: string, root: string): string {
  if (!isAbsolute(file)) return file;
  const rel = relative(resolve(root), file).split(sep).join('/');
  return rel === '' || escapesRoot(rel) || isAbsolute(rel) ? file : rel;
}

const featuresOf = (v: unknown): string[] | null =>
  Array.isArray(v)
    ? v.filter((f): f is string => typeof f === 'string' && f !== '')
    : null;

/** The optional P2 facts, set only when present so P1 shapes stay equal. */
const extras = (
  status: string | null,
  at: string | null,
): Pick<RunResult, 'status' | 'at'> => ({
  ...(status === null ? {} : { status }),
  ...(at === null ? {} : { at }),
});

function result(r: unknown, facts: RunFacts): RunResult | null {
  if (!isObj(r)) return null;
  const raw = typeof r.file === 'string' ? resultPath(r.file) : null;
  const file = text(raw === null ? null : underRoot(raw, facts.root));
  if (file === null) return null;
  return {
    file,
    title: text(r.title) ?? '',
    features: featuresOf(r.features),
    level: text(r.level) ?? facts.level,
    ...extras(text(r.status), facts.at),
    ...labelOf(facts.ranAgainst, r.ran_against),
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
