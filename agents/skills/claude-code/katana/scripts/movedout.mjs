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
import { isNoFile, touchedText, undo } from './testindex.mjs';

const leftTheTests = (s) => isTestFile(s.was) && !isTestFile(s.file);

/** git's own rule for a binary file, of which a diff shows no line. */
const isBinary = (text) => text.slice(0, 8000).includes('\0');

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
  const { file, hunks, malformed, exact } = section;
  const now = touchedText(repo, file);
  if (now === null) return exact && isNoFile(repo, file) ? '' : null;
  if (isBinary(now)) return now;
  // An edited file whose edits the diff does not show is not the old file.
  if (malformed || (!hunks.length && !exact)) return null;
  return undo(now, hunks);
}

/**
 * What the old file may have said. One text when that is certain. With a diff
 * from elsewhere, the base may not be the commit it was taken from: when git
 * and the disk both fit it and differ, both are returned, and none when
 * neither fits.
 */
function oldTexts(section, atBase, { repo, ownDiff }) {
  if (atBase !== null && ownDiff) return [atBase];
  const fits =
    atBase !== null &&
    (section.malformed || undo(atBase, reversed(section.hunks)) !== null);
  const texts = [fits ? atBase : null, fromDisk(section, repo)];
  return [...new Set(texts)].filter((t) => t !== null);
}

/**
 * The section that deletes `lines` from the old path. With `renamed` (the
 * section it replaces) the alarm reads imports and mocks from that instead.
 */
const deletionOf = ({ was }, lines, rest = {}) => {
  const hunk = { oldStart: 1, newStart: 0, oldLeft: 0, newLeft: 0 };
  const hunks = [{ ...hunk, lines: lines.map((l) => `-${l}`) }];
  return { file: was, was, deleted: true, malformed: false, hunks, ...rest };
};

/** Of a file that cannot be read, the old lines the diff itself shows. */
function shownDeletion(section) {
  const lines = section.hunks.flatMap((h) => h.lines);
  const old = lines.filter((l) => l[0] !== '+').map((l) => l.slice(1));
  return deletionOf(section, old, { renamed: section });
}

/** Of a file read, its deletion: one for each text it may have had. */
function deletionsOf(section, texts) {
  const { hunks, malformed } = section;
  // Edits that fit the file on disk are better evidence than a base that may
  // not be the diff's: with both, that file decides whether to alarm. A diff
  // cut short fits nothing for certain, so what it shows counts as well.
  const doubt = malformed || (texts.length > 1 && hunks.length > 0);
  const rest = doubt ? { renamed: section } : {};
  const lines = (text) => (isBinary(text) ? [] : text.split('\n'));
  const read = texts.map((t) => deletionOf(section, lines(t), rest));
  return malformed ? [...read, shownDeletion(section)] : read;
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
  const all = parseDiff(diff);
  const old = all.filter(leftTheTests).map((s) => s.was);
  const atBase = blobsAt(source.repo, source.base, old);
  const sections = all.flatMap((section) => {
    if (!leftTheTests(section)) return [section];
    const text = atBase.get(section.was) ?? null;
    const texts = oldTexts(section, text, source);
    const { was: from, file: to } = section;
    movedOut.push({ from, to, read: texts.length > 0 });
    return texts.length
      ? deletionsOf(section, texts)
      : [shownDeletion(section)];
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
