/**
 * What a change touched, for `canary check --base`.
 *
 * Compared from where the branch left the base, not from the base's tip, so
 * work that landed there since is not read as this change's. The working tree
 * is compared, not HEAD: a run before the commit has to see the same files as
 * the run after it. Renames are read as a delete and an add, so a moved test
 * counts as changed.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { nulList, readGit } from '../core/safe-git.js';

export interface Since {
  /** What `--base` was given. */
  ref: string;
  /** The commit the branch left the base at. */
  start: string;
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
   * Write the tree where the change starts into the empty folder `dir`.
   * False when git or tar could not.
   */
  unpackBase(dir: string): boolean;
  /** Where the change starts, or null when the base could not be used. */
  since: Since | null;
}

const unusable = (problem: string): Changes => ({
  problem,
  paths: [],
  touches: () => true,
  fromTop: () => null,
  unpackBase: () => false,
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

/** What changed under the checkout holding `path` since it left `ref`. */
export function changesSince(ref: string, path: string): Changes {
  const top = checkoutOf(path);
  if (!top) return unusable('this is not a git checkout');
  const verify = ['rev-parse', '--verify', '-q', `${ref}^{commit}`];
  if (readGit(top, verify) === null) {
    return unusable('that commit is not in this checkout');
  }
  const start = readGit(top, ['merge-base', ref, 'HEAD'])?.trim();
  if (!start) {
    return unusable('this checkout holds no shared commit with it');
  }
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
  const since = { ref, start };
  const unpackBase = (dir: string): boolean => unpack(top, start, dir);
  return { problem: null, paths, touches, fromTop, unpackBase, since };
}

/** `git archive` into a tar file beside the tree, then `tar` reads it back. */
function unpack(top: string, start: string, dir: string): boolean {
  const tar = join(dir, '.base.tar');
  const tree = join(dir, 'tree');
  if (readGit(top, ['archive', '--format=tar', '-o', tar, start]) === null) {
    return false;
  }
  try {
    mkdirSync(tree);
    const run = spawnSync('tar', ['-xf', tar, '-C', tree], { stdio: 'ignore' });
    return !run.error && run.status === 0;
  } finally {
    rmSync(tar, { force: true });
  }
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
