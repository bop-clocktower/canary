/**
 * What a change touched, for `canary check --base`.
 *
 * Compared from where the branch left the base, not from the base's tip, so
 * work that landed there since is not read as this change's. The working tree
 * is compared, not HEAD: a run before the commit has to see the same files as
 * the run after it. Renames are read as a delete and an add, so a moved test
 * counts as changed.
 */

import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { nulList, readGit } from '../core/safe-git.js';

export interface Changes {
  /** Why the base could not be used, or null when it was. */
  problem: string | null;
  /** Changed paths, relative to the top of the checkout. */
  paths: string[];
  touches(file: string): boolean;
}

const unusable = (problem: string): Changes => ({
  problem,
  paths: [],
  touches: () => true,
});

/** The name on disk: links resolved, letter case and accents as stored. */
function onDisk(path: string): string {
  try {
    return realpathSync.native(path).normalize('NFC');
  } catch {
    return path.normalize('NFC');
  }
}

/** Tracked and untracked paths that differ from `start`, or null. */
function changedPaths(top: string, start: string): string[] | null {
  const names = ['diff', '--name-only', '-z', '--no-renames'];
  const plain = ['--no-ext-diff', '--no-relative', start, '--'];
  const tracked = readGit(top, [...names, ...plain]);
  const added = ['ls-files', '-z', '--others', '--exclude-standard'];
  const untracked = readGit(top, added);
  if (tracked === null || untracked === null) return null;
  return [...nulList(tracked), ...nulList(untracked)].sort();
}

/** What changed under the checkout holding `path` since it left `ref`. */
export function changesSince(ref: string, path: string): Changes {
  const from = statSync(path).isFile() ? dirname(path) : path;
  const shown = readGit(from, ['rev-parse', '--show-toplevel']);
  const top = shown?.replace(/\r?\n$/, '');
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
  return { problem: null, paths, touches };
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
