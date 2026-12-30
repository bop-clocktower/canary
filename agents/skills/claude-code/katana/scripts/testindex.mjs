// testindex -- every test file in the repo, read once: titles and imports.

import fs from 'node:fs';

import { parseDiff } from './diffparse.mjs';
import { isTestFile } from './diffscan.mjs';
import { importsOf, mocksOf } from './imports.mjs';
import { JS_EXT, jsDeclarations } from './jsdecls.mjs';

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

function testNames(rel, text) {
  const names = [];
  for (const m of text.matchAll(PY_TEST_DEF)) names.push(m[1]);
  for (const m of text.matchAll(JS_TEST_CALL)) names.push(m[2]);
  if (JS_EXT.test(rel))
    for (const d of jsDeclarations(text)) if (d.each) names.push(d.name);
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
        names: testNames(rel, text),
        imports: importsOf(rel, text),
        mocks: mocksOf(rel, text),
      });
    }
    return index;
  };
}

/**
 * A file as it was before the diff: the text on disk with every hunk undone,
 * or null when the two do not match (a tree the diff was not taken from).
 */
export function undo(text, hunks) {
  const lines = text.split('\n');
  for (const { newStart, lines: body } of [...hunks].reverse()) {
    const side = (skip) =>
      body.filter((l) => l[0] !== skip).map((l) => l.slice(1));
    const after = side('-');
    // With no new-side lines, the hunk sits after the line it names.
    const at = after.length ? newStart - 1 : newStart;
    const found = lines.slice(at, at + after.length);
    if (at < 0 || found.join('\n') !== after.join('\n')) return null;
    lines.splice(at, after.length, ...side('+'));
  }
  return lines.join('\n');
}

/** The other way: a file as it was, with every hunk applied, or null. */
export function redo(text, hunks) {
  const flip = { '+': '-', '-': '+' };
  const reversed = hunks.map((h) => ({
    newStart: h.oldStart,
    lines: h.lines.map((l) => (flip[l[0]] ?? ' ') + l.slice(1)),
  }));
  return undo(text, reversed);
}

const entryFor = (rel, text) => ({
  imports: importsOf(rel, text),
  mocks: mocksOf(rel, text),
});

/** The path a deleted test's file had before the diff. */
export const oldPath = (deletion) => deletion.was ?? deletion.file;

/**
 * The text of a file the diff names, or null. Not looked up in the index: the
 * diff may have renamed a test to a name that is no longer a test's.
 */
export function touchedText(repo, file, maxBytes = Infinity) {
  if (file.split('/').includes('..')) return null;
  const abs = `${repo}/${file}`;
  const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
  return stat?.isFile() && stat.size <= maxBytes ? readTextSafe(abs) : null;
}

/** git's own rule for a binary file, of which a diff shows no line. */
export const isBinary = (text) => text.slice(0, 8000).includes('\0');

/** A file on disk that starts as a binary one does, however big it is. */
function startsBinary(abs) {
  const head = Buffer.alloc(8000);
  const fd = fs.openSync(abs, 'r');
  try {
    return head.subarray(0, fs.readSync(fd, head)).includes(0);
  } finally {
    fs.closeSync(fd);
  }
}

/** A submodule, a symlink or a binary file: nothing that holds a test. */
export function holdsNoTest(repo, file) {
  const abs = `${repo}/${file}`;
  const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (!stat?.isFile()) return stat !== undefined;
  try {
    return startsBinary(abs);
  } catch {
    return false; // unreadable: it may
  }
}

/** The old text of a file, or null when the diff and the disk cannot give it. */
function oldText(sections, disk) {
  const [section, ...others] = sections;
  if (others.length || section.malformed) return null;
  if (!section.deleted) return disk === null ? null : undo(disk, section.hunks);
  const lines = section.hunks.flatMap((h) => h.lines);
  return lines.map((l) => l.slice(1)).join('\n');
}

/** A file's text `[before, after]` the diff, or null when either is unknown. */
export function bothTexts(repo, diff, file) {
  const now = touchedText(repo, file);
  const touched = parseDiff(diff).filter((s) => s.file === file);
  const was = now === null ? null : oldText(touched, now);
  return was === null ? null : [was, now];
}

/** The lines a section shows, old and new. */
const shownText = (sections) =>
  sections
    .flatMap((s) => s.hunks.flatMap((h) => h.lines))
    .map((l) => l.slice(1))
    .join('\n');

/** The old file at `rel` as the sections that touch it, and the disk, show it. */
function viewOf(touched, disk, rel) {
  const text = touched.length ? oldText(touched, disk) : disk;
  if (text !== null) return { sure: true, entries: [entryFor(rel, text)] };
  const shown = shownText(touched);
  const views = disk === null ? [shown] : [shown, disk];
  return { sure: false, entries: views.map((v) => entryFor(rel, v)) };
}

/**
 * What the run can see: the repo's test files as they are now (lazily), and
 * each deleted test's file `before` the diff, read at its old path: the diff
 * may itself rename the file, or add or remove an import or a mock (#1333).
 * `sure` is false when the old file cannot be rebuilt; `entries` are then the
 * partial views there are, the lines the diff shows and the file on disk.
 */
export function scopeOf(repo, diff) {
  const index = testIndex(repo);
  const sections = parseDiff(diff);
  const seen = new Map();
  const rebuild = (deletion) => {
    const { file } = deletion;
    const rel = oldPath(deletion);
    const named = sections.filter((s) => s.file === file);
    // A rename out of the tests (movedout.mjs) is judged as the edit it was.
    // Its old text may not be the diff's when it is `unsure`: then it can tie
    // the test to the area, but a mock in it excuses nothing.
    const guesses = named.filter((s) => s.unsure);
    // An unedited one shows nothing to judge it by.
    const moves = guesses.map((s) => s.moved);
    const edits = new Set(moves.filter((m) => m.hunks.length));
    const touched = edits.size ? [...edits] : named.filter((s) => !s.unsure);
    const extra = guesses.map((s) => entryFor(rel, shownText([s])));
    if (extra.length && !touched.length) return { sure: false, entries: extra };
    const view = viewOf(
      touched,
      touchedText(repo, touched[0]?.file ?? file),
      rel,
    );
    view.entries.push(...extra.filter((e) => !e.mocks.length));
    return view;
  };
  const before = (deletion) => {
    const { file } = deletion;
    const key = `${file}\u0000${oldPath(deletion)}`;
    if (!seen.has(key)) seen.set(key, rebuild(deletion));
    return seen.get(key);
  };
  return {
    index,
    before,
    importsOf: (deletion) => before(deletion).entries.flatMap((e) => e.imports),
  };
}
