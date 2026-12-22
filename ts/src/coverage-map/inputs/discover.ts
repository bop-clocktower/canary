/**
 * Deployable discovery (wildcat D6): a directory with a framework marker
 * anywhere in the tree is a deployable. Workspace config is never read.
 * A directory whose only markers are candidates no rule recognised is
 * `unclassified`, so an unknown framework is shown rather than dropped.
 * A directory only a `yieldsToEnclosing` rule classifies (a stub
 * package.json: no bin, main or exports) is folded into a firmer enclosing
 * deployable, so it cannot take that deployable's files through `ownerOf`
 * (N2). Folded directories are returned, so the report counts them (T1).
 */
import { parseJsonOrNull } from '../../core/fs-glob.js';
import { globToRegExp } from '../glob.js';
import { isObj } from '../json.js';
import type { MarkerRule, MarkerTable } from '../markers.js';
import type {
  Deployable,
  DeployableKind,
  Folded,
  ReadFile,
  Unclassified,
} from '../types.js';

export interface Discovery {
  deployables: Deployable[];
  unclassified: Unclassified[];
  /** Stub directories folded into an enclosing deployable (T1). */
  folded: Folded[];
}

interface CompiledRule {
  kind: DeployableKind;
  rank: number;
  rule: MarkerRule;
  re: RegExp;
  depth: number;
}

interface Hit {
  dir: string;
  rank: number;
  kind: DeployableKind | null;
  marker: string;
  /** From a `yieldsToEnclosing` rule. */
  yields: boolean;
}

interface TreeIndex {
  files: ReadonlySet<string>;
  dirs: ReadonlySet<string>;
}

/** Rank of a candidate-only hit: below every real kind. */
const CANDIDATE_RANK = Number.MAX_SAFE_INTEGER;

/** `rel` inside `dir`, where `.` is the root. */
export function under(dir: string, rel: string): string {
  return dir === '.' ? rel : `${dir}/${rel}`;
}

/** `path` relative to `dir` (which must contain it). */
export function relativeTo(dir: string, path: string): string {
  return dir === '.' ? path : path.slice(dir.length + 1);
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '.' : path.slice(0, i);
}

/** The directory `depth` levels above `file`'s own, or null past the root. */
function ancestor(file: string, depth: number): string | null {
  let dir = parentOf(file);
  for (let i = 0; i < depth; i++) {
    if (dir === '.') return null;
    dir = parentOf(dir);
  }
  return dir;
}

function indexTree(files: readonly string[]): TreeIndex {
  const dirs = new Set<string>();
  for (const f of files) {
    for (let d = parentOf(f); d !== '.' && !dirs.has(d); d = parentOf(d))
      dirs.add(d);
  }
  return { files: new Set(files), dirs };
}

function compile(table: MarkerTable): CompiledRule[] {
  return table.kinds.flatMap((k, rank) =>
    k.rules.map((rule) => ({
      kind: k.kind,
      rank,
      rule,
      re: globToRegExp(rule.file),
      depth: rule.file.split('/').length - 1,
    })),
  );
}

function nearestPackage(dir: string, index: TreeIndex): string {
  for (let d = dir; ; d = parentOf(d)) {
    if (index.files.has(under(d, 'package.json'))) return d;
    if (d === '.') return dir;
  }
}

function hasSiblings(rule: MarkerRule, dir: string, index: TreeIndex): boolean {
  return (rule.withSiblings ?? []).every(
    (s) => index.files.has(under(dir, s)) || index.dirs.has(under(dir, s)),
  );
}

function containsAll(
  patterns: readonly string[],
  file: string,
  read: ReadFile,
): boolean {
  if (patterns.length === 0) return true;
  const text = read(file);
  return text !== null && patterns.every((p) => new RegExp(p, 'm').test(text));
}

function hasJsonKeys(
  keys: readonly string[],
  file: string,
  read: ReadFile,
): boolean {
  if (keys.length === 0) return true;
  const parsed = parseJsonOrNull(read(file));
  return isObj(parsed) && keys.every((k) => Object.hasOwn(parsed, k));
}

function ruleHit(
  c: CompiledRule,
  file: string,
  index: TreeIndex,
  read: ReadFile,
): Hit | null {
  const dir = ancestor(file, c.depth);
  if (dir === null || !c.re.test(relativeTo(dir, file))) return null;
  if (
    !hasSiblings(c.rule, dir, index) ||
    !containsAll(c.rule.contains ?? [], file, read) ||
    !hasJsonKeys(c.rule.jsonKeys ?? [], file, read)
  ) {
    return null;
  }
  const owner =
    c.rule.owner === 'nearest-package' ? nearestPackage(dir, index) : dir;
  return {
    dir: owner,
    rank: c.rank,
    kind: c.kind,
    marker: relativeTo(owner, file),
    yields: c.rule.yieldsToEnclosing === true,
  };
}

function candidateHit(file: string, candidates: readonly RegExp[]): Hit | null {
  const name = file.slice(file.lastIndexOf('/') + 1);
  if (!candidates.some((re) => re.test(name))) return null;
  return {
    dir: parentOf(file),
    rank: CANDIDATE_RANK,
    kind: null,
    marker: name,
    yields: false,
  };
}

export function discover(
  files: readonly string[],
  table: MarkerTable,
  read: ReadFile,
): Discovery {
  const index = indexTree(files);
  const rules = compile(table);
  const candidates = table.candidates.map((c) => globToRegExp(c));
  const byDir = new Map<string, Hit[]>();
  for (const file of files) {
    const hits = rules
      .map((c) => ruleHit(c, file, index, read))
      .filter((h): h is Hit => h !== null);
    const found =
      hits.length > 0
        ? hits
        : [candidateHit(file, candidates)].filter((h): h is Hit => h !== null);
    for (const h of found) {
      const list = byDir.get(h.dir);
      if (list) list.push(h);
      else byDir.set(h.dir, [h]);
    }
  }
  return group(byDir);
}

const depthOf = (id: string): number => (id === '.' ? 0 : id.split('/').length);

function group(byDir: ReadonlyMap<string, Hit[]>): Discovery {
  const deployables: Deployable[] = [];
  const unclassified: Unclassified[] = [];
  const yielding = new Set<string>();
  for (const id of [...byDir.keys()].sort()) {
    const hits = byDir.get(id) ?? [];
    const rank = Math.min(...hits.map((h) => h.rank));
    const best = hits.filter((h) => h.rank === rank);
    const markers = [...new Set(best.map((h) => h.marker))].sort();
    const kind = best[0]?.kind ?? null;
    if (kind === null) unclassified.push({ id, markers });
    else deployables.push({ id, kind, markers });
    if (kind !== null && best.every((h) => h.yields)) yielding.add(id);
  }
  return { ...fold(deployables, yielding), unclassified };
}

/**
 * Splits off each yielding deployable a firm one encloses. A yielding one
 * no firm deployable encloses (a package under a root that is only a
 * package) stays.
 */
function fold(
  deployables: readonly Deployable[],
  yielding: ReadonlySet<string>,
): { deployables: Deployable[]; folded: Folded[] } {
  const firm = deployables.filter((d) => !yielding.has(d.id));
  const kept: Deployable[] = [];
  const folded: Folded[] = [];
  for (const d of deployables) {
    const into = yielding.has(d.id) ? deepestEnclosing(d.id, firm) : null;
    if (into === null) kept.push(d);
    else folded.push({ id: d.id, into: into.id });
  }
  return { deployables: kept, folded };
}

/** The deepest deployable in `outer` strictly containing `id`, or null. */
function deepestEnclosing(
  id: string,
  outer: readonly Deployable[],
): Deployable | null {
  let best: Deployable | null = null;
  for (const o of outer) {
    if (!encloses(o.id, id)) continue;
    if (best === null || depthOf(o.id) > depthOf(best.id)) best = o;
  }
  return best;
}

/** True when directory `outer` strictly contains directory `inner`. */
function encloses(outer: string, inner: string): boolean {
  return outer !== inner && (outer === '.' || inner.startsWith(`${outer}/`));
}

/** The deepest deployable containing `file`; a nested one owns its files. */
export function ownerOf(
  file: string,
  deployables: readonly Deployable[],
): Deployable | null {
  let best: Deployable | null = null;
  for (const d of deployables) {
    if (d.id !== '.' && !file.startsWith(`${d.id}/`)) continue;
    if (best === null || depthOf(d.id) > depthOf(best.id)) best = d;
  }
  return best;
}
