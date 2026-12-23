// testindex -- every test file in the repo, read once: titles and imports.

import fs from 'node:fs';

import { isTestFile } from './diffscan.mjs';
import { importsOf, mocksOf } from './imports.mjs';

// Heavy/ignored directories never worth walking for test files (#395).
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
  '.mypy_cache',
  '.pytest_cache',
  '.tox',
  'coverage',
  '.next',
  '.turbo',
]);

/**
 * Enumerate repo test files, pruning heavy dirs. Deterministic (sorted).
 * @returns {[string, string][]} [relPosixPath, absolutePath] pairs.
 */
export function repoTestFiles(repo) {
  return repoFiles(repo, isTestFile);
}

/**
 * Every file `keep(rel)` accepts, walked as `repoTestFiles` walks: the same
 * pruned dirs, the same order. units.mjs reads quarantined suites with it.
 * @returns {[string, string][]} [relPosixPath, absolutePath] pairs.
 */
export function repoFiles(repo, keep) {
  const results = [];
  const walk = (absDir, relDir) => {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    const dirs = [];
    const files = [];
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) dirs.push(e.name);
      } else if (e.isFile()) {
        files.push(e.name);
      }
    }
    for (const name of files.sort()) {
      const rel = relDir ? `${relDir}/${name}` : name;
      if (keep(rel)) results.push([rel, `${absDir}/${name}`]);
    }
    for (const name of dirs.sort()) {
      walk(`${absDir}/${name}`, relDir ? `${relDir}/${name}` : name);
    }
  };
  walk(String(repo), '');
  return results;
}

const PY_TEST_DEF = /^\s*(?:async\s+)?def\s+(test\w*)\s*\(/gm;
const JS_TEST_CALL =
  /\b(?:describe|context|it|test)(?:\.\w+)?\s*\(\s*(['"`])(.*?)\1/g;

function testNames(text) {
  const names = [];
  for (const m of text.matchAll(PY_TEST_DEF)) names.push(m[1]);
  for (const m of text.matchAll(JS_TEST_CALL)) names.push(m[2]);
  return names;
}

const readTextSafe = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

/**
 * A lazy accessor for `{rel, names, imports, mocks}` per readable test file, so a run
 * that never needs the repo never walks it, and one that does walks it once.
 * A file that cannot be read is skipped, not fatal (#395).
 */
function testIndex(repo) {
  let index = null;
  return () => {
    if (index !== null) return index;
    index = [];
    for (const [rel, abs] of repoTestFiles(repo)) {
      const text = readTextSafe(abs);
      if (text === null) continue;
      index.push({
        rel,
        names: testNames(text),
        imports: importsOf(rel, text),
        mocks: mocksOf(rel, text),
      });
    }
    return index;
  };
}

const stripAb = (p) =>
  p.startsWith('a/') || p.startsWith('b/') ? p.slice(2) : p;

/** The line a hunk starts at on its new side, as an index to splice at. */
function hunkStart(header) {
  const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(header);
  if (!m) return -1;
  // With no new-side lines, the hunk sits after the line it names.
  return m[2] === '0' ? Number(m[1]) : Number(m[1]) - 1;
}

/** One line under a file's header: a hunk header, or a line of a hunk. */
function addDiffLine(file, raw) {
  if (raw.startsWith('@@'))
    file.hunks.push({ at: hunkStart(raw), before: [], after: [] });
  if (!/^[-+ ]/.test(raw)) return;
  const line = raw.slice(1);
  file.text += `${line}\n`;
  const hunk = file.hunks.at(-1);
  if (raw[0] !== '+') hunk?.before.push(line);
  if (raw[0] !== '-') hunk?.after.push(line);
}

/**
 * Every file a diff touches: its `text` from the hunk lines of both sides, its
 * `hunks` with each side apart, and whether the diff deletes it.
 */
function diffFiles(diff) {
  const files = new Map();
  let minus = null;
  let file = null;
  for (const raw of String(diff).split('\n')) {
    if (raw.startsWith('diff --git')) file = minus = null;
    else if (raw.startsWith('--- ')) minus = stripAb(raw.slice(4).trim());
    else if (raw.startsWith('+++ ')) {
      const plus = stripAb(raw.slice(4).trim());
      const deleted = plus === '/dev/null';
      file = { text: '', hunks: [], deleted };
      files.set(deleted ? minus : plus, file);
    } else if (file) addDiffLine(file, raw);
  }
  return files;
}

/**
 * A file as it was before the diff: the text on disk with every hunk undone,
 * or null when the two do not match (a tree the diff was not taken from).
 */
function undo(text, hunks) {
  const lines = text.split('\n');
  for (const { at, before, after } of [...hunks].reverse()) {
    const found = lines.slice(at, at + after.length);
    if (at < 0 || found.join('\n') !== after.join('\n')) return null;
    lines.splice(at, after.length, ...before);
  }
  return lines.join('\n');
}

const entryFor = (rel, text) => ({
  imports: importsOf(rel, text),
  mocks: mocksOf(rel, text),
});

/**
 * What the run can see: the repo's test files as they are now (lazily), and
 * each file `before` the diff, which is what a deleted test is judged by: the
 * diff may itself add or remove an import or a mock (#1333). `sure` is false
 * when the old file cannot be rebuilt; `entries` are then the two partial views
 * there are, the file on disk and the lines the diff shows.
 */
export function scopeOf(repo, diff) {
  const index = testIndex(repo);
  const files = diffFiles(diff);
  const seen = new Map();
  const rebuild = (file) => {
    const touched = files.get(file);
    const disk = index().find((e) => e.rel === file);
    if (!touched) return { sure: true, entries: disk ? [disk] : [] };
    const text = touched.deleted
      ? touched.hunks.flatMap((h) => h.before).join('\n')
      : disk && undo(readTextSafe(`${repo}/${file}`) ?? '', touched.hunks);
    if (typeof text === 'string')
      return { sure: true, entries: [entryFor(file, text)] };
    const shown = entryFor(file, touched.text);
    return { sure: false, entries: disk ? [disk, shown] : [shown] };
  };
  const before = (file) => {
    if (!seen.has(file)) seen.set(file, rebuild(file));
    return seen.get(file);
  };
  return {
    index,
    before,
    importsOf: (file) => before(file).entries.flatMap((e) => e.imports),
  };
}
