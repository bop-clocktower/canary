/**
 * The one answer to "which files in this tree are tests?" (#755).
 *
 * Extracted from `cli-commands.ts`, where it was private, because
 * `canary-cassandra`'s skill CLI needs the SAME answer as `canary
 * vacuity-check`. The four Tier-0 detectors are meant to be mergeable by a
 * single consumer, and two collectors disagreeing about the denominator is the
 * quietest way for that to stop being true: the same run would report a
 * different `checked` depending on which door it came through.
 *
 * The walk's ignore set is load-bearing (#566): a dependency's own test suite
 * is not the consumer's to fix. One downstream run before that fix produced 254
 * of 256 findings inside `node_modules`, with the only `critical` in vendored
 * code.
 */

import { readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

import { ignoredPaths } from './ignored-paths.js';
import { JS_TEST_EXTENSIONS } from './static-linter.js';

/** True when `p` is a readable directory. A missing path is not one. */
export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Directories never worth walking; see the module docstring for why. */
const IGNORED_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
  '.next',
  '.nuxt',
]);

/** True when `p` is a symlink that resolves to a regular file. */
function isLinkToFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

interface WalkOptions {
  /** Follow a symlink to a FILE. A linked directory is never walked. */
  links?: boolean;
  /** Paths to leave out, files or directories. */
  ignored?: ReadonlySet<string>;
  /**
   * Called with each directory below the root holding its own `.git` -- a
   * worktree, clone or submodule -- which is then left out. Omit to walk them.
   */
  onNestedRepo?: (dir: string) => void;
}

/**
 * Every file under `dir`. A linked DIRECTORY is never walked, so a link cycle
 * cannot loop. Appends to one array rather than spreading each child's result
 * into `push()`, which overflows the stack past ~100k entries (#1362).
 */
function walkFiles(
  dir: string,
  options: WalkOptions = {},
  out: string[] = [],
  root = dir,
): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  const { links, ignored, onNestedRepo } = options;
  if (onNestedRepo && dir !== root && entries.some((e) => e.name === '.git')) {
    onNestedRepo(dir);
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (ignored?.has(full)) continue;
    if (e.isDirectory()) {
      if (!IGNORED_DIRS.has(e.name)) walkFiles(full, options, out, root);
    } else if (e.isFile()) out.push(full);
    else if (links && e.isSymbolicLink() && isLinkToFile(full)) out.push(full);
  }
  return out;
}

/**
 * `*.test.*` / `*.spec.*` over every extension the scanners can actually read
 * -- `.mjs` and `.cjs` included, which is the half of #566 that made a
 * directory of ESM tests collect zero files. The Python half is below.
 */
const JS_TEST_FILE_RE = new RegExp(
  `\\.(test|spec)\\.(${JS_TEST_EXTENSIONS.map((e) => e.slice(1)).join('|')})$`,
);

/** Both halves of pytest's default `python_files` (#1748). */
const PY_TEST_FILE_RE = /^test_.*\.py$|_test\.py$/;

/**
 * True when a bare file name is one {@link collectTestFiles} collects -- the
 * ONE answer to "is this file name a test?". The guardian's `isTestPath`
 * calls it too, so the scanners and the PR gate cannot disagree (#1748: they
 * did, and `*_test.py` was both silently unscanned and asked for its own
 * test). Exported so a file's absence from an inventory can be read correctly
 * (#1500): a `conftest.py` is absent because no inventory ever lists it, not
 * because it was deleted.
 */
export function isCollectedTestFile(name: string): boolean {
  return PY_TEST_FILE_RE.test(name) || JS_TEST_FILE_RE.test(name);
}

/**
 * Recursive test-file glob (union of the test patterns), sorted by path.
 *
 * Leaves out what git ignores and any nested checkout (#1362). Each nested
 * checkout git does NOT ignore is passed to `onNestedRepo`, so a caller can
 * say that the scan was narrowed.
 */
export function collectTestFiles(
  dir: string,
  onNestedRepo: (dir: string) => void = () => {},
): string[] {
  return walkFiles(dir, { ignored: ignoredPaths(dir), onNestedRepo })
    .filter((p) => isCollectedTestFile(basename(p)))
    .sort();
}

/**
 * {@link collectTestFiles} plus symlinks to test files. For asking whether a
 * test still exists (#1561), not for scanning: the inventory does not collect
 * a linked test, so its absence there says nothing about the disk. For the same
 * reason it filters nothing: a gitignored test missing here would be read as
 * deleted, and its history retired.
 */
export function collectTestFilesAndLinks(dir: string): string[] {
  return walkFiles(dir, { links: true })
    .filter((p) => isCollectedTestFile(basename(p)))
    .sort();
}

/** Human-readable list of what {@link collectTestFiles} looks for. */
export const SCANNABLE_DESC = `test_*.py, *_test.py, *.test|spec.{${JS_TEST_EXTENSIONS.map(
  (e) => e.slice(1),
).join(',')}}`;
