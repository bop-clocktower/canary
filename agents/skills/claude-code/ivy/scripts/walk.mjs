// walk -- the test files under the paths canary-ivy was given (#1780).
//
// No symlink is followed. A symlinked test file or directory found in the
// tree, or named directly, is returned in `refused` so the report can list it
// as not read; every file that is read must resolve inside the realpath of
// the root it was found under. Split from fixtures.mjs, which stays a parser.

import fs from 'node:fs';
import path from 'node:path';

import { InputError, isSymlink, within } from './safe-read.mjs';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'vendor',
  '.venv',
  'venv',
  'dist',
  'build',
  'coverage',
  '__pycache__',
]);

const TEST_FILE = [
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /^test_.*\.py$/,
  /_test\.py$/,
  /^conftest\.py$/,
  /Test\.php$/,
  /^test-.*\.php$/,
];

const isTestFile = (name) => TEST_FILE.some((re) => re.test(name));

/** A symlink worth naming: one that stands where a test file or directory would. */
function refuseLink(entry, full, out) {
  if (
    isTestFile(entry.name) ||
    fs.statSync(full, { throwIfNoEntry: false })?.isDirectory()
  ) {
    out.refused.push(full);
  }
}

function walkDir(dir, rootReal, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) refuseLink(entry, full, out);
    else if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkDir(full, rootReal, out);
    } else if (entry.isFile() && isTestFile(entry.name)) {
      if (within(rootReal, fs.realpathSync(full))) out.files.push(full);
      else out.refused.push(full);
    }
  }
}

function walkOne(p, out) {
  const abs = path.resolve(p);
  if (isSymlink(abs)) return out.refused.push(abs);
  if (!fs.existsSync(abs)) throw new InputError(`path not found: ${p}`);
  if (fs.statSync(abs).isDirectory()) walkDir(abs, fs.realpathSync(abs), out);
  else out.files.push(abs);
}

/**
 * Every test file under `paths`, and every symlink refused on the way. A
 * regular file named explicitly is always included.
 *
 * @param {string[]} paths
 * @returns {{files: string[], refused: string[]}} sorted absolute paths
 */
export function walkTestFiles(paths) {
  const out = { files: [], refused: [] };
  for (const p of paths) walkOne(p, out);
  return {
    files: [...new Set(out.files)].sort(),
    refused: [...new Set(out.refused)].sort(),
  };
}
