/**
 * What a change touched, for `canary check --base`.
 *
 * Compared from where the branch left the base, not from the base's tip, so
 * work that landed there since is not read as this change's. The working tree
 * is compared, not HEAD: a run before the commit has to see the same files as
 * the run after it. Renames are read as a delete and an add, so a moved test
 * counts as changed.
 */

import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { nulList, readGit } from '../core/safe-git.js';

export interface Since {
  /** What `--base` was given. */
  ref: string;
  /** The commit the branch left the base at. */
  start: string;
}

/** The lines a change added to a file: their numbers now, and their text. */
export interface Added {
  at: Set<number>;
  texts: string[];
}

export interface Changes {
  /** Why the base could not be used, or null when it was. */
  problem: string | null;
  /** Changed paths, relative to the top of the checkout. */
  paths: string[];
  touches(file: string): boolean;
  /** The file's path from the top of the checkout, or null outside it. */
  fromTop(file: string): string | null;
  /**
   * Lay out the tree where the change starts in the empty folder `dir`: the
   * alias configs with their text, every other file empty. False when git
   * could not.
   */
  sketchBase(dir: string): boolean;
  /** A file's text where the change starts, by its `fromTop` path, or null. */
  baseText(path: string): string | null;
  /** The lines the change added to `file`, or null if git can't say. */
  addedLines(file: string): Added | null;
  /** Where the change starts, or null when the base could not be used. */
  since: Since | null;
}

const unusable = (problem: string): Changes => ({
  problem,
  paths: [],
  touches: () => true,
  fromTop: () => null,
  sketchBase: () => false,
  baseText: () => null,
  addedLines: () => null,
  since: null,
});

/**
 * The name on disk: links resolved, letter case and accents as stored. A path
 * that is gone is named from the nearest folder that is still there.
 */
function onDisk(path: string): string {
  try {
    return realpathSync.native(path).normalize('NFC');
  } catch {
    const parent = dirname(path);
    if (parent === path) return path;
    return join(onDisk(parent), basename(path)).normalize('NFC');
  }
}

/** The folder git is asked about `path` from. */
const folderOf = (path: string): string =>
  statSync(path).isFile() ? dirname(path) : path;

/** The top of the checkout holding `path`, or null outside one. */
function checkoutOf(path: string): string | null {
  const shown = readGit(folderOf(path), ['rev-parse', '--show-toplevel']);
  return shown?.replace(/\r?\n$/, '') || null;
}

/** The scanned path, and how paths from the top of the checkout map onto it. */
export interface Scope {
  /** The top of the checkout, where the ledger is. */
  top: string;
  /** The scanned path from `top`, or '' when it is `top`. */
  inside: string;
  has(file: string): boolean;
  /** Its absolute path, spelled the way the scanned path was given. */
  full(file: string): string;
}

export function scopeOf(path: string): Scope {
  const top = checkoutOf(path) ?? folderOf(path);
  const inside = relative(onDisk(top), onDisk(path)).split(sep).join('/');
  const folder = inside === '' ? '' : `${inside}/`;
  const name = (file: string): string => file.normalize('NFC');
  return {
    top,
    inside,
    has: (file) => name(file) === inside || name(file).startsWith(folder),
    full: (file) =>
      name(file) === inside
        ? path
        : join(path, name(file).slice(folder.length)),
  };
}

/** `path` as the reader would type it from `cwd`. */
export function shown(path: string, cwd: string): string {
  const rel = relative(cwd, path);
  if (rel === '') return '.';
  if (isAbsolute(rel) || rel.split(sep)[0] === '..') return path;
  return rel.split(sep).join('/');
}

/** A new, empty folder under the system's temporary one, links resolved. */
export const scratchDir = (prefix: string): string =>
  realpathSync(mkdtempSync(join(tmpdir(), prefix)));

/** Tracked and untracked paths that differ from `start`, or null. */
function changedPaths(top: string, start: string): string[] | null {
  const names = ['diff', '--name-only', '-z', '--no-renames'];
  // A repo can tell git to leave its submodules out of a diff.
  const plain = ['--no-ext-diff', '--no-relative', '--ignore-submodules=none'];
  const tracked = readGit(top, [...names, ...plain, start, '--']);
  const added = ['ls-files', '-z', '--others', '--exclude-standard'];
  const untracked = readGit(top, added);
  if (tracked === null || untracked === null) return null;
  return [...nulList(tracked), ...nulList(untracked)].sort();
}

/** Where the branch in `top` left `ref`, or why that can't be told. */
function startOf(
  top: string,
  ref: string,
): { start: string } | { problem: string } {
  const verify = ['rev-parse', '--verify', '-q', `${ref}^{commit}`];
  if (readGit(top, verify) === null) {
    return { problem: 'that commit is not in this checkout' };
  }
  const start = readGit(top, ['merge-base', ref, 'HEAD'])?.trim();
  return start
    ? { start }
    : { problem: 'this checkout holds no shared commit with it' };
}

/** What changed under the checkout holding `path` since it left `ref`. */
export function changesSince(ref: string, path: string): Changes {
  const top = checkoutOf(path);
  if (!top) return unusable('this is not a git checkout');
  const found = startOf(top, ref);
  if ('problem' in found) return unusable(found.problem);
  const { start } = found;
  const paths = changedPaths(top, start);
  if (paths === null) return unusable('git could not list the changed files');

  const root = onDisk(top);
  const changed = new Set(paths.map((p) => join(root, p).normalize('NFC')));
  // A linked test counts as changed when the link or the file it names did.
  const touches = (file: string): boolean =>
    changed.has(onDisk(file)) ||
    changed.has(join(onDisk(dirname(file)), basename(file)).normalize('NFC'));
  const fromTop = (file: string): string | null => {
    const path = relative(root, onDisk(file)).split(sep).join('/');
    return path === '' || path.startsWith('../') || isAbsolute(path)
      ? null
      : path;
  };
  // `cat-file` hands back the stored bytes, so no smudge filter (git-lfs, say)
  // runs, and nothing is fetched.
  const baseText = (file: string): string | null =>
    readGit(top, ['cat-file', 'blob', `${start}:${file}`]);
  return {
    problem: null,
    paths,
    touches,
    fromTop,
    sketchBase: (dir) => sketch(top, start, dir, baseText),
    baseText,
    addedLines: (file) => {
      const path = fromTop(file);
      return path === null ? null : addedLines(top, start, path);
    },
    since: { ref, start },
  };
}

/** The configs a path alias is read from; see `path-aliases.ts`. */
const ALIAS_CONFIG = /^(?:tsconfig|jsconfig)(?:\.[\w-]+)*\.json$/;

/**
 * The base tree as the detectors need it. Path aliases are read from the
 * configs and only checked to exist elsewhere, so the rest are empty files:
 * no file's text is copied that no one reads. A config that `extends` one
 * by another name finds it empty, so its aliases are lost at the base.
 */
function sketch(
  top: string,
  start: string,
  dir: string,
  baseText: (file: string) => string | null,
): boolean {
  const out = readGit(top, ['ls-tree', '-r', '-z', '--full-tree', start]);
  if (out === null) return false;
  // The alias lookup stops at the top of a checkout, which it knows by this.
  writeFileSync(join(dir, '.git'), '');
  const made = new Set<string>([dir]);
  for (const entry of nulList(out)) {
    const tab = entry.indexOf('\t');
    const [mode, type] = entry.slice(0, tab).split(' ');
    const path = entry.slice(tab + 1);
    // Links and submodules have no base copy. Neither does a path git would
    // refuse to check out.
    if (type !== 'blob' || mode === '120000') continue;
    if (isAbsolute(path) || path.split('/').includes('..')) continue;
    const file = join(dir, path);
    const folder = dirname(file);
    if (!made.has(folder)) mkdirSync(folder, { recursive: true });
    made.add(folder);
    const text = ALIAS_CONFIG.test(basename(path)) ? baseText(path) : '';
    if (text === null) return false;
    writeFileSync(file, text);
  }
  return true;
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)/;

/** The lines `path` gained since `start`, working tree included. */
function addedLines(top: string, start: string, path: string): Added | null {
  const diff = ['diff', '-U0', '--no-renames', '--no-ext-diff', '--no-color'];
  // A file that only went from CRLF to LF gained nothing.
  const plain = ['--no-textconv', '--ignore-cr-at-eol'];
  const out = readGit(top, [
    ...diff,
    ...plain,
    start,
    '--',
    `:(literal)${path}`,
  ]);
  if (out === null) return null;
  const added: Added = { at: new Set(), texts: [] };
  let next: number | null = null;
  for (const line of out.split('\n')) {
    const hunk = HUNK.exec(line);
    if (hunk) next = Number(hunk[1]);
    else if (line.startsWith('diff --git')) next = null;
    else if (next !== null && line.startsWith('+')) {
      added.at.add(next);
      added.texts.push(line.slice(1));
      next += 1;
    }
  }
  return added;
}

const LOCKFILE =
  /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|(?:poetry|uv|pdm|Pipfile|composer)\.lock|requirements.*\.txt)$/;
const JS_TEST_CONFIG =
  /^(?:(?:vitest|vite|jest|playwright|cypress|karma|wdio)(?:\.[\w-]+)*\.(?:config|conf|workspace)\.\w+|vitest\.workspace\.\w+|jest\.config\.\w+|\.mocharc(?:\.\w+)?|(?:tsconfig|jsconfig)(?:\.[\w-]+)*\.json)$/;
const OTHER_TEST_CONFIG =
  /^(?:conftest\.py|pytest\.ini|tox\.ini|setup\.cfg|pyproject\.toml|phpunit\.xml(?:\.dist)?)$/;

/** A file that can change how every test runs: a lockfile or a test config. */
export function isTestSetup(path: string): boolean {
  const name = basename(path);
  return [LOCKFILE, JS_TEST_CONFIG, OTHER_TEST_CONFIG].some((re) =>
    re.test(name),
  );
}

/** Every setting of the user's own that changes a diff is turned off. */
const DIFF = [
  ...['diff', '--no-ext-diff', '--no-textconv', '--no-color'],
  ...['--no-relative', '--submodule=short', '-U3', '-M'],
  ...['--src-prefix=a/', '--dst-prefix=b/'],
];

/** The text of the change, uncommitted work included. Throws, never ''. */
export function diffSince(since: Since, top: string): string {
  const diff = readGit(top, [...DIFF, since.start, '--']);
  if (diff === null) throw new Error('git could not give the diff');
  return diff;
}
