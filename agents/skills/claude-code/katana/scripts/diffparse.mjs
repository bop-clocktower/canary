// diffparse -- a unified diff as its files and hunks (#1333).
//
// The one reader of diff structure: diffscan finds deletions in it, testindex
// undoes its hunks. A hunk is consumed by the counts in its header, so an added
// line `++ b/x` (`+++ b/x` in the diff) is content, never a file header. Counts
// that do not add up mark the file `malformed`; its lines are still read.

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const stripAb = (p) =>
  p.startsWith('a/') || p.startsWith('b/') ? p.slice(2) : p;

/** The path a `---` or `+++` line names; null for /dev/null. */
function headerPath(raw) {
  const target = stripAb(raw.slice(4).trim());
  return target === '/dev/null' ? null : target;
}

/**
 * @typedef {{oldStart: number, newStart: number, oldLeft: number,
 *            newLeft: number, lines: string[]}} Hunk
 * @typedef {{file: string, was: string, deleted: boolean, malformed: boolean,
 *            hunks: Hunk[]}} DiffFile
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
  st.file = st.hunk = null;
  st.was = was;
}

function enterFile(st, raw) {
  const now = headerPath(raw);
  const file = now ?? st.was;
  if (file === null) return;
  st.file = {
    file,
    was: st.was ?? file,
    deleted: now === null,
    malformed: false,
    hunks: [],
  };
  st.files.push(st.file);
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

/** A line no open hunk expects: a header, a stray hunk line, or prose. */
function outsideHunk(st, raw, next) {
  if (raw.startsWith('--- ') && next.startsWith('+++ '))
    return leaveFile(st, headerPath(raw));
  if (raw.startsWith('+++ ') && !st.hunk) return enterFile(st, raw);
  if (st.file && raw !== '-- ' && /^(?:@@|[-+ ])/.test(raw))
    return hunkLine(st, raw);
  // The next `diff --git`, or the text between the patches of a mail.
  if (raw !== '') leaveFile(st, null);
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
 * @param {string} diff
 * @returns {DiffFile[]}
 */
export function parseDiff(diff) {
  const st = { files: [], file: null, hunk: null, was: null };
  const lines = String(diff).split('\n');
  lines.forEach((raw, i) => {
    if (raw.startsWith('\\')) return; // "\ No newline at end of file"
    if (st.hunk && take(st.hunk, raw)) return;
    endHunk(st);
    outsideHunk(st, raw, lines[i + 1] ?? '');
  });
  endHunk(st);
  return st.files;
}
