// movedout -- a test file the diff renamed to a path no runner collects (#2120).
//
// `flow.test.ts` renamed to `flow.ts` runs none of its tests any more, and an
// unedited rename has no `-` line to say so. Such a section is replaced by the
// deletion of the old file, so everything downstream (the ledger row, the
// alarm, the mocks it had) treats it exactly as a deletion. The old text is not
// in the diff: it is read from git at the base, or undone from the file on disk.

import { parseDiff } from './diffparse.mjs';
import { isTestFile, runGit } from './diffscan.mjs';
import { touchedText, undo } from './testindex.mjs';

const leftTheTests = (s) => isTestFile(s.was) && !isTestFile(s.file);

/** The text of `file` in the commit `base`, or null. */
function textAt(repo, base, file) {
  if (base === null) return null;
  try {
    return runGit(repo, 'cat-file', 'blob', `${base}:${file}`);
  } catch {
    return null; // not there, or not a commit this repo has
  }
}

/** The hunks of the diff that would undo this one. */
const reversed = (hunks) => {
  const flip = { '+': '-', '-': '+' };
  return hunks.map((h) => ({
    newStart: h.oldStart,
    lines: h.lines.map((l) => (flip[l[0]] ?? ' ') + l.slice(1)),
  }));
};

/** The file on disk with the rename's edits undone, or null when it cannot be. */
function fromDisk(section, repo) {
  const { hunks, malformed, exact } = section;
  // An edited file whose edits the diff does not show is not the old file.
  if (malformed || (!hunks.length && !exact)) return null;
  const now = touchedText(repo, section.file);
  return now === null ? null : undo(now, hunks);
}

/**
 * What the old file may have said. One text when that is certain. With a diff
 * from elsewhere, the base may not be the commit it was taken from: when git
 * and the disk both fit it and differ, both are returned, and none when
 * neither fits.
 */
function oldTexts(section, { repo, base, ownDiff }) {
  const atBase = textAt(repo, base, section.was);
  if (atBase !== null && ownDiff) return [atBase];
  const fits =
    atBase !== null &&
    (section.malformed || undo(atBase, reversed(section.hunks)) !== null);
  const texts = [fits ? atBase : null, fromDisk(section, repo)];
  return [...new Set(texts)].filter((t) => t !== null);
}

/** The section that deletes `lines` from the old path. */
const deletionOf = ({ was }, lines, rest = {}) => {
  const hunk = { oldStart: 1, newStart: 0, oldLeft: 0, newLeft: 0 };
  const hunks = [{ ...hunk, lines: lines.map((l) => `-${l}`) }];
  return { file: was, was, deleted: true, malformed: false, hunks, ...rest };
};

/** Of a file that cannot be read, the old lines the diff itself shows. */
function shownDeletion(section) {
  const lines = section.hunks.flatMap((h) => h.lines);
  const old = lines.filter((l) => l[0] !== '+').map((l) => l.slice(1));
  return deletionOf(section, old, { malformed: true }); // not the whole file
}

/**
 * The sections of a diff with every rename out of the tests made a deletion,
 * and those renames as `{from, to, read}`. Two possible old texts are two
 * deletions of one path, which the rest of katana already reads as in doubt.
 * @param {{repo: string, base: string|null, ownDiff: boolean}} source
 *   `ownDiff` when katana took the diff itself, from `base`.
 */
export function expandMovedOut(diff, source) {
  const movedOut = [];
  const sections = parseDiff(diff).flatMap((section) => {
    if (!leftTheTests(section)) return [section];
    const texts = oldTexts(section, source);
    const { was: from, file: to } = section;
    movedOut.push({ from, to, read: texts.length > 0 });
    if (!texts.length) return [shownDeletion(section)];
    return texts.map((t) => deletionOf(section, t.split('\n')));
  });
  return { sections, movedOut };
}

/** The renames worth reporting: a file that held no test lost none. */
export const lossesOf = (movedOut, deletions) =>
  movedOut
    .map((m) => ({
      ...m,
      tests: deletions.filter((d) => d.file === m.from).length,
    }))
    .filter((m) => !m.read || m.tests > 0);
