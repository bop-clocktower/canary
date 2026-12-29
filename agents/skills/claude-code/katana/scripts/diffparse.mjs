// diffparse -- a unified diff as its files and hunks (#1333).
//
// The one reader of diff structure: diffscan finds deletions in it, testindex
// undoes its hunks. A hunk is consumed by the counts in its header, so an added
// line `++ b/x` (`+++ b/x` in the diff) is content, never a file header. Counts
// that do not add up mark the file `malformed`; its lines are still read.

import { numberPatches } from './patchorder.mjs';

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const stripAb = (p) =>
  p.startsWith('a/') || p.startsWith('b/') ? p.slice(2) : p;

const ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };

/** One piece of a quoted path, as bytes: an escape, or the text between two. */
function pathBytes(piece) {
  if (piece[0] !== '\\') return [...Buffer.from(piece)];
  if (piece.length === 4) return [parseInt(piece.slice(1), 8)];
  return [ESCAPES[piece[1]] ?? piece.charCodeAt(1)];
}

/** A path git quoted (`"t\303\266.ts"`: a control or non-ASCII byte), or as is. */
function unquote(p) {
  const quoted = /^"(.*)"$/.exec(p);
  if (!quoted) return p;
  const pieces = quoted[1].split(/(\\[0-7]{3}|\\.)/).filter(Boolean);
  return Buffer.from(pieces.flatMap(pathBytes)).toString('utf8');
}

/** The path a `---` or `+++` line names; null for /dev/null. */
function headerPath(raw) {
  // git ends a name that has a space with a tab.
  const target = stripAb(unquote(raw.slice(4).replace(/[\t\r]+$/, '')));
  return target === '/dev/null' ? null : target;
}

/**
 * @typedef {{oldStart: number, newStart: number, oldLeft: number,
 *            newLeft: number, lines: string[]}} Hunk
 * @typedef {{file: string, was: string, deleted: boolean, malformed: boolean,
 *            hunks: Hunk[], exact?: boolean, oids?: string[],
 *            created?: boolean, before?: () => string[],
 *            patch?: number, date?: number,
 *            source?: string, inOrder?: boolean, unsure?: boolean,
 *            moved?: DiffFile}} DiffFile
 *   `exact` is set on a rename: whether git called the two files identical.
 *   `oids` are the old and new blob of its `index` line; `patch`, `date`,
 *   `source` and `inOrder` say which patch of a series it is in (patchorder.mjs).
 *   `created` is set when there was no old file. movedout.mjs sets `before` on a
 *   section of a series (what its file may have been before it), and `moved`
 *   (the rename) and `unsure` on the deletion that a rename stands for.
 */

/** @returns {Hunk|null} */
function openHunk(raw) {
  const m = HUNK_RE.exec(raw);
  if (!m) return null;
  return {
    oldStart: Number(m[1]),
    oldLeft: Number(m[2] ?? 1),
    newStart: Number(m[3]),
    newLeft: Number(m[4] ?? 1),
    lines: [],
  };
}

/** Take `raw` as the hunk's next line, if its counts still expect one. */
function take(hunk, raw) {
  // An editor that trims whitespace leaves a blank context line empty.
  const old = raw[0] !== '+';
  const now = raw[0] !== '-';
  if (!/^(?:[-+ ]|$)/.test(raw)) return false;
  if ((old && hunk.oldLeft === 0) || (now && hunk.newLeft === 0)) return false;
  hunk.oldLeft -= Number(old);
  hunk.newLeft -= Number(now);
  hunk.lines.push(raw);
  return true;
}

const isOpen = (hunk) => hunk.oldLeft > 0 || hunk.newLeft > 0;

/** Leave the current file; `was` is the old path when a `---` line did it. */
function leaveFile(st, was) {
  st.file = st.hunk = st.head = null;
  st.was = was;
}

const HEAD_RE =
  /^(rename from|rename to|(?:dis)?similarity index|index|copy (?:from|to)|(?:old|new|new file|deleted file) mode) (.*?)\r?$/;

/** Start a file section, in the patch it belongs to. */
function addFile(st, section) {
  if (st.gap) st.patch += 1;
  st.gap = false;
  const { patch, date, source } = st;
  const file = { ...section, oids: st.oids, patch, date, source };
  st.files.push(file);
  return file;
}

const BINARY_RE = /^(?:Binary files |GIT binary patch)/;
const PATCH_RE = /^(commit|From) [0-9a-f]{7,}/;
const DATE_RE = /^(?:Author)?Date: +(.*)/;

/** Read the first line of a patch, or its date. */
function patchLine(st, raw) {
  const source = PATCH_RE.exec(raw)?.[1];
  if (source) Object.assign(st, { source, binary: false, date: undefined });
  const date = DATE_RE.exec(raw)?.[1];
  if (date) st.date ??= Date.parse(date) || undefined;
}

/**
 * A line between two files that is not git's header: the next patch starts
 * after it, unless it is the data of a binary file.
 */
function prose(st, raw) {
  patchLine(st, raw);
  if (BINARY_RE.test(raw)) st.binary = true;
  if (!st.binary) st.gap = true;
}

/**
 * A line of git's own header. A rename is a file section from here on: an
 * unedited one has no `---`, `+++` or hunk to say that it happened.
 */
function headLine(st, [, key, value]) {
  if (key === 'similarity index') st.head.exact = value === '100%';
  if (key === 'rename from') st.head.was = unquote(value);
  if (key === 'index') {
    st.oids = value.split(' ')[0].split('..');
    if (st.renamed) st.renamed.oids = st.oids;
  }
  if (key !== 'rename to' || st.head.was === undefined) return;
  const { was, exact = true } = st.head;
  const rest = { deleted: false, malformed: false, hunks: [], exact };
  st.renamed = addFile(st, { file: unquote(value), was, ...rest });
}

/** The rename whose hunks follow this `+++` line, or null. */
function takeRenamed(st, raw) {
  const { renamed } = st;
  st.renamed = null;
  const path = unquote(raw.slice(4).trim());
  return renamed && path.endsWith(renamed.file.trim()) ? renamed : null;
}

function enterFile(st, raw) {
  st.file = takeRenamed(st, raw);
  if (st.file) return;
  const now = headerPath(raw);
  const file = now ?? st.was;
  if (file === null) return;
  st.file = addFile(st, {
    file,
    was: st.was ?? file,
    created: st.was === null,
    deleted: now === null,
    malformed: false,
    hunks: [],
  });
}

/** A hunk header, or a line past the end of the last hunk. */
function hunkLine(st, raw) {
  if (raw.startsWith('@@')) {
    st.hunk = openHunk(raw);
    if (st.hunk) st.file.hunks.push(st.hunk);
    else st.file.malformed = true;
    return;
  }
  // More lines than the header counted. Read them: a deletion may be here.
  st.file.malformed = true;
  st.hunk?.lines.push(raw);
}

/**
 * The next `diff --git`, a line of its header, or the text between a mail's
 * patches. The header ends at the first line that is not one of git's, so a
 * commit message that says `rename from x` renames nothing.
 */
function betweenFiles(st, raw) {
  const { head } = st;
  const field = head && HEAD_RE.exec(raw);
  if (raw !== '') leaveFile(st, null);
  st.head = field && head;
  if (field) return headLine(st, field);
  st.renamed = null;
  st.oids = undefined;
  if (raw.startsWith('diff --git '))
    Object.assign(st, { head: {}, binary: false });
  else if (raw !== '') prose(st, raw);
}

/** A line no open hunk expects: a header, a stray hunk line, or prose. */
function outsideHunk(st, raw, next) {
  if (raw.startsWith('--- ') && next.startsWith('+++ '))
    return leaveFile(st, headerPath(raw));
  if (raw.startsWith('+++ ') && !st.hunk) return enterFile(st, raw);
  if (st.file && raw !== '-- ' && /^(?:@@|[-+ ])/.test(raw))
    return hunkLine(st, raw);
  betweenFiles(st, raw);
}

/** A hunk that ends before its counts are met was cut short. */
function endHunk(st) {
  if (!st.hunk || !isOpen(st.hunk)) return;
  st.file.malformed = true;
  st.hunk.oldLeft = st.hunk.newLeft = 0;
}

/**
 * Every file section of a diff, in order. `file` is the path after the diff
 * (before it, for a deleted file) and `was` the path before it.
 * Sections already read are returned as they are.
 * @param {string|DiffFile[]} diff
 * @returns {DiffFile[]}
 */
export function parseDiff(diff) {
  if (Array.isArray(diff)) return diff;
  const st = { files: [], file: null, hunk: null, was: null, patch: 0 };
  const lines = String(diff).split('\n');
  lines.forEach((raw, i) => {
    if (raw.startsWith('\\')) return; // "\ No newline at end of file"
    if (st.hunk && take(st.hunk, raw)) return;
    endHunk(st);
    outsideHunk(st, raw, lines[i + 1] ?? '');
  });
  endHunk(st);
  return numberPatches(st.files);
}
