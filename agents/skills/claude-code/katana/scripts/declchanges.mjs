// declchanges -- the tests of one file section that a line cannot show, before
// and after it (#2126).
//
// The hunk may show neither the title nor the table of a parameterised test, so
// the two whole texts are compared where they could be read (wholetexts.mjs).
// A diff from elsewhere can have two, from git and from the disk; a test that
// is gone in either is gone. With none, the lines of the hunks are compared.

import { JS_EXT, hunkDeclarations, jsDeclarations } from './jsdecls.mjs';

/** A test one of the line patterns would miss, on at least one side. */
const isExtra = (d) => d.extra && !d.member;

/** The lines of a hunk without those of the other side. */
const sideOf = (hunk, other) =>
  hunk.lines
    .filter((l) => l[0] !== other)
    .map((l) => l.slice(1))
    .join('\n');

/** What the hunks show of the file before and after them. */
function shownView({ hunks }) {
  const side = (other, start) => {
    const read = hunks.map((h) => hunkDeclarations(sideOf(h, other), start(h)));
    const cut = read.reduce((n, r) => n + r.cut, 0);
    return { decls: read.flatMap((r) => r.decls), cut };
  };
  const before = side('+', (h) => h.oldStart);
  const after = side('-', (h) => h.newStart);
  const hidden = before.cut > after.cut;
  return { before: before.decls, after: after.decls, hidden };
}

const viewsOf = (section) =>
  section.texts?.length
    ? section.texts.map((t) => ({
        before: jsDeclarations(t.before),
        after: jsDeclarations(t.after),
      }))
    : [shownView(section)];

/** Is it a JS/TS file, on either side? */
export const readable = (s) => JS_EXT.test(s.file) || JS_EXT.test(s.was);

/**
 * Did the diff take a test away and show only the start of it, with nothing to
 * read its title from?
 */
export const hidesTitle = (section) =>
  readable(section) && !section.texts?.length && shownView(section).hidden;

/** `[before, after]` of each title that has a declaration a line cannot show. */
function pairsOf({ before, after }) {
  const pairs = new Map();
  [before, after].forEach((decls, side) => {
    for (const d of decls) {
      if (!pairs.has(d.title)) pairs.set(d.title, [[], []]);
      pairs.get(d.title)[side].push(d);
    }
  });
  return [...pairs.values()].filter((p) => p.flat().some((d) => d.extra));
}

/**
 * The lines the hunks take away and add, each with the number of its run of
 * changed lines: `[gone, came]`.
 */
function changedLines({ hunks }) {
  const [gone, came] = [new Map(), new Map()];
  let run = 0;
  for (const h of hunks) {
    let [was, now] = [h.oldStart, h.newStart];
    run += 1;
    for (const l of h.lines) {
      if (l[0] === '-') gone.set(was++, run);
      else if (l[0] === '+') came.set(now++, run);
      else [was, now, run] = [was + 1, now + 1, run + 1];
    }
  }
  return [gone, came];
}

/**
 * Of `found`, declarations of one title, those the diff changed: on a changed
 * line, in a run with more of the title on this side than on the other, since
 * an edit has as many on both. The next best when there is none.
 * @param {object[]} found
 * @param {[object[], Map<number, number>]} side all of the title on this side,
 *   and the changed lines there
 * @param {[object[], Map<number, number>]} other the same of the other side
 */
function changedOf(found, [all, lines], [others, otherLines]) {
  const on = found.filter((d) => lines.has(d.line));
  const inRun = (list, at, run) =>
    list.filter((d) => at.get(d.line) === run).length;
  const more = on.filter((d) => {
    const run = lines.get(d.line);
    return inRun(all, lines, run) > inRun(others, otherLines, run);
  });
  return [more, on, found].find((list) => list.length) ?? [];
}

/** The declarations that carry a marker more often than before. */
function newSkips([before, after], [gone, came]) {
  const having = (list, marker) => list.filter((d) => d.marker === marker);
  const markers = new Set(after.filter(isExtra).map((d) => d.marker));
  return [...markers].filter(Boolean).flatMap((marker) => {
    const [had, has] = [having(before, marker), having(after, marker)];
    if (has.length <= had.length) return [];
    return changedOf(has.filter(isExtra), [has, came], [had, gone]);
  });
}

/**
 * What one title went through, as `{state, decl, by}`: `by` is how many of its
 * declarations came or went, on one change only (see patchorder.mjs).
 */
function changesOf([before, after], lines) {
  const extras = (list) => list.filter(isExtra).length;
  const by = extras(after) - extras(before);
  return statesOf([before, after], lines).map((c, i) => ({
    ...c,
    by: i ? 0 : by,
  }));
}

function statesOf([before, after], lines) {
  const [gone, came] = lines;
  const skipped = newSkips([before, after], lines).map((decl) => ({
    state: 'skipped',
    decl,
  }));
  const all = (list, state) => list.map((decl) => ({ state, decl }));
  if (after.length < before.length) {
    const extras = before.filter(isExtra);
    const lost = changedOf(extras, [before, gone], [after, came]);
    return [...all(lost.slice(0, 1), 'removed'), ...skipped];
  }
  if (!before.length) return [...all(after, 'added'), ...skipped];
  // Both names: a new pair of quotes can change where a name ends.
  return [...all([...before, ...after], 'kept'), ...skipped];
}

/**
 * The changes to the declarations of a section that a line cannot show:
 * `removed`, `added` or `kept` (on both sides, so that a `-` line that names it
 * took nothing away), and `skipped`.
 * @returns {{state: string, name: string, line: number, marker: string,
 *            by: number}[]}
 */
export function declChanges(section) {
  if (!readable(section)) return [];
  const lines = changedLines(section);
  const named = viewsOf(section).flatMap((view, i) =>
    pairsOf(view)
      .flatMap((pair) => changesOf(pair, lines))
      .map(({ state, by, decl: { name, line, marker } }) => ({
        state,
        name,
        line,
        marker,
        // A second view may take more away, but adds nothing again.
        by: i ? Math.min(by, 0) : by,
      })),
  );
  const of = (state) =>
    new Set(named.filter((c) => c.state === state).map((c) => c.name));
  const lost = of('removed');
  return named.filter(
    (c) => !lost.has(c.name) || !['kept', 'added'].includes(c.state),
  );
}
