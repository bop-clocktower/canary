// wholetexts -- each file of a diff as it was before and after it (#2126).
//
// The diff shows hunks; a title or a table can lie outside them. The old text
// is read from git at the base, and the new one is that with the hunks applied.
// A diff from elsewhere may not start at the base, so the file on disk, with
// the hunks undone, is a second answer. In a series each patch starts from the
// text the one before it left. A text that does not fit the hunks is no answer.

import { hidesTitle, readable } from './declchanges.mjs';
import { isTestFile } from './diffscan.mjs';
import { blobsAt } from './gitblobs.mjs';
import { redo, touchedText, undo } from './testindex.mjs';

// Past this a file is not read: no test file is so big (as in movedout.mjs).
const MAX_BYTES = 50 * 1024 * 1024;

const isTest = (s) => isTestFile(s.file) || isTestFile(s.was);

const oldLines = (s, sign) =>
  s.hunks
    .flatMap((h) => h.lines)
    .filter((l) => l[0] === sign)
    .map((l) => l.slice(1))
    .join('\n');

/** A file the section creates or deletes: its hunk is all of it. */
function shownWhole(s) {
  if (s.malformed || s.hunks.length !== 1) return null;
  if (s.deleted) return { before: oldLines(s, '-'), after: '' };
  const { oldStart, lines } = s.hunks[0];
  const created = oldStart === 0 && lines.every((l) => l[0] === '+');
  return created ? { before: '', after: oldLines(s, '+') } : null;
}

/** The sections of each patch, first patch first; one at a time if unordered. */
function patchesOf(sections) {
  if (sections.some((s) => s.inOrder === false))
    return sections.map((s) => [s]);
  const patches = new Map();
  for (const s of sections) {
    const at = s.patch ?? 0;
    if (!patches.has(at)) patches.set(at, []);
    patches.get(at).push(s);
  }
  return [...patches.entries()].sort(([a], [b]) => a - b).map(([, p]) => p);
}

/**
 * Walk the patches from one end, carrying each path's text along. `read` gives
 * the text a path starts with and `step` the other side of a section.
 * @returns {Map<object, [string, string]>} section -> [this side, other side]
 */
function walk(patches, { read, from, to, step }) {
  const now = new Map();
  const found = new Map();
  for (const patch of patches) {
    const moves = patch.map((s) => {
      const start = [now.get(from(s)), read(from(s))];
      const fits = start.find((t) => t != null && step(t, s.hunks) !== null);
      const text = s.malformed || fits === undefined ? null : fits;
      const other = text === null ? null : step(text, s.hunks);
      if (text !== null) found.set(s, [text, other]);
      return [s, other];
    });
    // All of a patch happens at once: a path can be handed on within it.
    for (const [s] of moves) now.delete(from(s));
    for (const [s, text] of moves) now.set(to(s), text);
  }
  return found;
}

/** The answer from git first, then the one from the disk where it differs. */
function answersOf(fromGit, fromDisk, ownDiff) {
  const texts = fromGit ? [{ before: fromGit[0], after: fromGit[1] }] : [];
  if (!fromDisk || (ownDiff && fromGit)) return texts;
  const [after, before] = fromDisk;
  return before === fromGit?.[0] ? texts : [...texts, { before, after }];
}

/** Each path at the base, with the patches done one after the other. */
function fromBase(patches, open, { repo, base, maxBytes }) {
  const paths = [...new Set(open.map((s) => s.was))];
  const atBase = blobsAt(repo, base, paths, maxBytes);
  const read = (file) => atBase.get(file);
  return walk(patches, {
    read,
    from: (s) => s.was,
    to: (s) => s.file,
    step: redo,
  });
}

/** Each path on disk, with the patches undone, the last one first. */
function fromDisk(patches, { repo, maxBytes }) {
  const texts = new Map();
  const read = (file) => {
    if (!texts.has(file)) texts.set(file, touchedText(repo, file, maxBytes));
    return texts.get(file);
  };
  return walk([...patches].reverse(), {
    read,
    from: (s) => s.file,
    to: (s) => s.was,
    step: undo,
  });
}

/**
 * Give each JS/TS test file its `texts`: `{before, after}`, two of them when
 * git and the disk differ, none when neither fits the diff.
 * @param {{repo: string, base: string|null, ownDiff: boolean,
 *          maxBytes?: number}} source
 */
export function withTexts(sections, source) {
  const from = { maxBytes: MAX_BYTES, ...source };
  const mine = sections.filter((s) => isTest(s) && readable(s));
  const open = mine.filter((s) => {
    const whole = shownWhole(s);
    s.texts = whole ? [whole] : [];
    return !whole && s.hunks.length > 0;
  });
  if (!open.length) return sections;
  const patches = patchesOf(mine);
  const git = fromBase(patches, open, from);
  const sure = source.ownDiff && open.every((s) => git.has(s));
  const disk = sure ? new Map() : fromDisk(patches, from);
  for (const s of open)
    s.texts = answersOf(git.get(s), disk.get(s), source.ownDiff);
  return sections;
}

/**
 * Test files whose hunks do not add up, or that lose a test whose title the
 * diff does not show: a deletion in one may be missing.
 */
export const malformedFiles = (files) => [
  ...new Set(
    files
      .filter((s) => isTest(s) && (s.malformed || hidesTitle(s)))
      .map((s) => s.file),
  ),
];
