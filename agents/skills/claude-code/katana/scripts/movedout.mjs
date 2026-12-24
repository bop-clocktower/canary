// movedout -- a test file the diff renamed to a path no runner collects (#2120).
//
// `flow.test.ts` renamed to `flow.ts` runs none of its tests any more, and an
// unedited rename has no `-` line to say so. Such a section is replaced by the
// deletion of the old file, so everything downstream (the ledger row, the
// alarm, the mocks it had) treats it exactly as a deletion. The old text is not
// in the diff: it is read from git at the base, or undone from the file on disk.
// A submodule or a binary file holds no test, so it is read as an empty one.

import { parseDiff } from './diffparse.mjs';
import { isTestFile } from './diffscan.mjs';
import { blobsAt } from './gitblobs.mjs';
import { holdsNoTest, isBinary, touchedText, undo } from './testindex.mjs';

const leftTheTests = (s) => isTestFile(s.was) && !isTestFile(s.file);

// Past this a file is reported as unread: no test file is so big.
const MAX_BYTES = 50 * 1024 * 1024;

/** The hunks of the diff that would undo this one. */
const reversed = (hunks) => {
  const flip = { '+': '-', '-': '+' };
  return hunks.map((h) => ({
    newStart: h.oldStart,
    lines: h.lines.map((l) => (flip[l[0]] ?? ' ') + l.slice(1)),
  }));
};

/**
 * `text` with what other patches of the series did to `path` done (`by` 1, the
 * patches before the rename) or undone (`by` -1, those after it), or null when
 * they do not fit it.
 */
function replay(text, path, { section, all }, by) {
  const at = (s) => (s.patch ?? 0) * by;
  const named = all.filter((s) => s.file === path || s.was === path);
  const others = named.filter((s) => at(s) < at(section));
  others.sort((a, b) => at(a) - at(b));
  return others.reduce(
    (t, s) =>
      t === null ? null : undo(t, by > 0 ? reversed(s.hunks) : s.hunks),
    text,
  );
}

/** The first of `texts` that takes the hunks, as `[it, it with them undone]`. */
function firstFit(texts, hunks) {
  for (const text of texts) {
    const result = text === null ? null : undo(text, hunks);
    if (result !== null) return [text, result];
  }
  return [null, null];
}

/**
 * The text of a path at one end of the series when nothing is there: '' if a
 * patch on the way creates it (from the base) or deletes it (up to the disk).
 */
const absent = (all, path, how) =>
  all.some((s) => s.file === path && s[how]) ? '' : null;

/** The file on disk with the section's edits undone, or null when it cannot be. */
function fromDisk(section, { repo, all, maxBytes = MAX_BYTES }) {
  const { file, hunks, malformed, exact } = section;
  if ((exact || !hunks.length) && holdsNoTest(repo, file)) return '';
  const now = touchedText(repo, file, maxBytes) ?? absent(all, file, 'deleted');
  // An edited file whose edits the diff does not show is not the old file.
  if (now === null || malformed || (!hunks.length && !exact)) return null;
  return firstFit([replay(now, file, { section, all }, -1), now], hunks)[1];
}

/** The old file as git has it at the base, or null when the diff is not of it. */
function fromBase(section, blob, { all }) {
  const atBase = blob ?? absent(all, section.was, 'created');
  if (atBase === null) return null;
  if (section.malformed) return atBase;
  const then = replay(atBase, section.was, { section, all }, 1);
  return firstFit([then, atBase], reversed(section.hunks))[0];
}

/**
 * What the old file may have said, and whether that is certain: it is in
 * katana's own diff, or when git and the disk agree. A diff from elsewhere may
 * not start at the base, and the disk may have moved on. Then every text that
 * fits the diff is returned, and none when neither does.
 */
function oldTexts(section, atBase, source) {
  if (atBase !== null && source.ownDiff) return { texts: [atBase], sure: true };
  const base = fromBase(section, atBase, source);
  const disk = fromDisk(section, source);
  const texts = [base, disk].filter((t) => t !== null);
  return { texts: [...new Set(texts)], sure: base !== null && base === disk };
}

/** The section that deletes `lines` from the old path. */
const deletionOf = (section, lines, sure) => {
  const hunk = { oldStart: 1, newStart: 0, oldLeft: 0, newLeft: 0 };
  const hunks = [{ ...hunk, lines: lines.map((l) => `-${l}`) }];
  const gone = { file: section.was, deleted: true, malformed: false, hunks };
  return { ...section, ...gone, moved: section, unsure: !sure };
};

/** The deletion of the old lines the diff itself shows. */
function shownDeletion(section) {
  const lines = section.hunks.flatMap((h) => h.lines);
  const old = lines.filter((l) => l[0] !== '+').map((l) => l.slice(1));
  return deletionOf(section, old, false);
}

/** A rename's deletion: one for each text the old file may have had. */
function deletionsOf(section, { texts, sure }) {
  const lines = (text) => (isBinary(text) ? [] : text.split('\n'));
  const read = texts.map((t) => deletionOf(section, lines(t), sure));
  // A diff cut short fits nothing for certain, so what it shows counts too.
  const shown = !texts.length || section.malformed;
  return shown ? [...read, shownDeletion(section)] : read;
}

const isSeries = (all) => all.some((s) => s.patch !== all[0].patch);

/**
 * Let a section of a series say what its file was before it, for patchorder.mjs
 * to tell a new test from a second one of the same title.
 */
function withBefore(section, blob, source) {
  let texts = null;
  const read = () =>
    [fromBase(section, blob, source), fromDisk(section, source)].filter(
      (t) => t !== null,
    );
  return { ...section, before: () => (texts ??= read()) };
}

/**
 * The sections of a diff with every rename out of the tests made a deletion,
 * and those renames as `{from, to, read}`.
 * @param {{repo: string, base: string|null, ownDiff: boolean,
 *          maxBytes?: number}} source
 *   `ownDiff` when katana took the diff itself, from `base`.
 */
export function expandMovedOut(diff, source) {
  const movedOut = [];
  const all = parseDiff(diff);
  const series = isSeries(all);
  const read = series
    ? (s) => isTestFile(s.file) || isTestFile(s.was)
    : leftTheTests;
  const old = [...new Set(all.filter(read).map((s) => s.was))];
  const { repo, base, maxBytes = MAX_BYTES } = source;
  const atBase = blobsAt(repo, base, old, maxBytes);
  const sections = all.flatMap((section) => {
    const text = atBase.get(section.was) ?? null;
    const from = { ...source, all };
    if (!leftTheTests(section))
      return [series ? withBefore(section, text, from) : section];
    const known = oldTexts(section, text, from);
    const { was, file: to } = section;
    movedOut.push({ from: was, to, read: known.texts.length > 0 });
    return deletionsOf(section, known);
  });
  return { sections, movedOut };
}

/**
 * The renames worth reporting. One is left out when its old file was read and
 * no test was found in it: that is what katana can see, not proof that it held
 * none (an `it.each`, or a title on its own line, is not seen).
 */
export const lossesOf = (movedOut, deletions) =>
  movedOut
    .map((m) => ({
      ...m,
      tests: deletions.filter((d) => d.file === m.from).length,
    }))
    .filter((m) => !m.read || m.tests > 0);
