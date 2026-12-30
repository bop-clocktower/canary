// patchorder -- which of two changes to one test came last (#2120 review).
//
// `git format-patch` and `git log -p` put several patches in one diff. A test
// edited in one and deleted in a later one is gone, though a `+` line declares
// it; one deleted and added back later is not. Within a patch nothing comes
// first: there a `+` line always means the test is still there.

const same = (a, b) => Boolean(a && b) && (a.startsWith(b) || b.startsWith(a));

/** Does `next` start from the file that `prev` left? */
const follows = (prev, next) =>
  prev.file === next.was && same(prev.oids?.[1], next.oids?.[0]);

/** Above 0 when the files run oldest first, below 0 newest first. */
function fileVotes(sections) {
  const byPath = new Map();
  let votes = 0;
  for (const s of sections) {
    for (const prev of new Set([byPath.get(s.was), byPath.get(s.file)])) {
      if (!prev || prev.patch === s.patch) continue;
      votes += Number(follows(prev, s)) - Number(follows(s, prev));
    }
    byPath.set(s.was, s).set(s.file, s);
  }
  return votes;
}

/** Is `s` an edit of the file that the rename `r` made, or was it before `r`? */
const afterRename = (r, s) =>
  s.was !== s.file || s.created || r.was === r.file
    ? 0
    : Number(r.file === s.file) - Number(r.was === s.file);

/**
 * The same from the paths, for a rename that has no blob ids: an edit of the
 * new path comes after the rename, one of the old path before it.
 */
function pathVotes(sections) {
  const byPath = new Map();
  let votes = 0;
  for (const s of sections) {
    for (const prev of new Set([byPath.get(s.was), byPath.get(s.file)])) {
      if (!prev || prev.patch === s.patch) continue;
      votes += afterRename(prev, s) - afterRename(s, prev);
    }
    byPath.set(s.was, s).set(s.file, s);
  }
  return votes;
}

function dateVotes(sections) {
  let votes = 0;
  sections.forEach(({ date }, i) => {
    const before = sections[i - 1]?.date;
    if (date && before) votes += Math.sign(date - before);
  });
  return votes;
}

/**
 * 1 for oldest first, -1 for newest first, 0 when a `git log` does not show
 * which. A mail series is read in its order, and so are diffs simply joined
 * when nothing in them shows another.
 */
function directionOf(sections) {
  const files = Math.sign(fileVotes(sections));
  if (files) return files;
  if (sections.some((s) => s.source === 'From')) return 1;
  if (sections.some((s) => s.source !== 'commit')) {
    return Math.sign(pathVotes(sections)) || 1;
  }
  return Math.sign(dateVotes(sections));
}

/**
 * Does `s` start another diff than the one whose files are `seen`, by path?
 * One diff names a path once, or twice when a rename hands it on. `left` holds
 * the renames by the path they emptied: a log that runs newest first shows the
 * patch that made or edited that file after them, and no single diff does.
 */
function startsOver(s, seen, left) {
  const prev = seen.get(s.was);
  const unknown = prev && !(prev.oids && s.oids);
  return (
    seen.has(s.file) ||
    Boolean(unknown) ||
    madeFor(s, prev) ||
    madeFor(left.get(s.file), s)
  );
}

/**
 * Is `s` a change of the file before the rename `away`, and not one with it?
 * Two changes of one diff start from the same blob. A log does not show merges,
 * so the blob that `s` made need not be the one that was renamed.
 */
function madeFor(away, s) {
  if (!away || !s) return false;
  if (follows(s, away)) return true;
  const together = same(away.oids?.[0], s.oids?.[0]);
  return s.was === s.file && !s.created && !together;
}

/** Tell apart the diffs that were joined with no text between them. */
function splitJoined(sections) {
  let seen = new Map();
  let left = new Map();
  let joins = 0;
  let last;
  for (const s of sections) {
    const next = s.patch !== last;
    const joined = !next && startsOver(s, seen, left);
    if (next || joined) [seen, left] = [new Map(), new Map()];
    if (joined) joins += 1;
    last = s.patch;
    seen.set(s.file, s);
    left.set(s.was, s);
    s.patch += joins;
  }
}

/**
 * Number the patch each section is in, as `patch`: the later one is higher.
 * `inOrder` is false when a log does not show which way it runs.
 */
export function numberPatches(sections) {
  splitJoined(sections);
  const direction = directionOf(sections);
  for (const s of sections) {
    s.patch *= direction || 1;
    s.inOrder = direction !== 0;
  }
  return sections;
}

/** Does a line of the section that starts with `sign` name the test? */
const says = (section, sign, name) =>
  section.hunks.some((h) =>
    h.lines.some((l) => l[0] === sign && l.includes(name)),
  );

/** Does a text declare the test? A title is all between two of one quote. */
const declares = (text, name) =>
  text.includes(`def ${name}`) ||
  ["'", '"', '`'].some((q) => text.includes(q + name + q));

/** The texts the file may have had before this section, or none. */
const textsBefore = ({ created, before }) =>
  created ? [''] : (before?.() ?? []);

/**
 * Did the diff only add the test, or a second one of its title, and take no
 * more than that away again? A file can declare one title twice, so a `+` line
 * alone does not say that it is new. In doubt, it was there and it is gone.
 */
function onlyAdded(first, events, name) {
  if (!first.every((e) => e.added && !says(e.section, '-', name))) return false;
  const known = first.map((e) => textsBefore(e.section));
  if (known.some((texts) => !texts.length)) return false;
  if (!known.flat().some((text) => declares(text, name))) return true;
  const partial = ({ section }) => section.moved || section.malformed;
  return !events.some(partial) && events.reduce((n, e) => n + e.by, 0) >= 0;
}

/**
 * Does the event only change a test where it stood? Then it does not bring back
 * one whose file a rename took away: git never shows a rename of a file and an
 * edit of it in place in one diff, so the edit is from another branch. A log
 * does not show the merge, which may have thrown that edit away (#2133).
 */
const editsInPlace = ({ section, by }, name) =>
  section.was === section.file &&
  !section.created &&
  (by === 0 || says(section, '-', name));

/** What one patch does to a test: the `events` of it that name the test. */
function step(state, events, name) {
  const moved = events.some((e) => e.section.moved);
  const away = state.away || moved;
  if (events.some((e) => e.added && !(away && editsInPlace(e, name))))
    return { ...state, here: true, away: false };
  if (events.some((e) => e.back))
    return { ...state, here: state.left, away: false };
  // An edit beside the rename says nothing; a removal there still counts.
  if (!moved && events.some((e) => e.added)) return state;
  // Its file was renamed out of the tests, and may be renamed back.
  return { here: false, left: moved && state.here, away };
}

/** The events of each patch, first patch first, reading in `sign`. */
function byPatch(events, sign) {
  const at = (e) => (e.section.patch ?? 0) * sign;
  const patches = [...new Set(events.map(at))].sort((a, b) => a - b);
  return patches.map((p) => events.filter((e) => at(e) === p));
}

/** Is a test that was there before the diff gone after it, read in `sign`? */
function goneAfter(events, name, sign) {
  const patches = byPatch(events, sign);
  // One that the diff itself added first took nothing with it when it went.
  if (patches.length > 1 && onlyAdded(patches[0], events, name)) return false;
  const start = { here: true, left: false, away: false };
  return !patches.reduce((state, p) => step(state, p, name), start).here;
}

/**
 * The sections that rename the file of these events back to its test path,
 * with the test: no patch dropped it while the file was away.
 */
function returnsOf(sections, events, name) {
  const dropped = (s) => says(s, '-', name) && !says(s, '+', name);
  const moves = events.flatMap((e) => e.section.moved ?? []);
  return moves.flatMap((moved) => {
    const away = sections.filter((s) => !s.moved && s.was === moved.file);
    return [moved, ...away].some(dropped)
      ? []
      : away.filter((s) => s.file === moved.was);
  });
}

/** What the diff does to each test, by key, in the order it was done. */
export function testLog(sections) {
  const signs = sections.some((s) => s.inOrder === false) ? [1, -1] : [1];
  const events = new Map();
  return {
    /** `by`: how many declarations of it the line adds, -1 for one it takes. */
    note(key, section, added, by = 0) {
      if (!events.has(key)) events.set(key, []);
      events.get(key).push({ section, added, by });
    },
    /** Is the test gone once the whole diff is applied? In doubt, it is. */
    gone(key, name) {
      const own = events.get(key);
      const back = returnsOf(sections, own, name).map((section) => ({
        section,
        by: 0,
        back: true,
      }));
      return signs.some((sign) => goneAfter([...own, ...back], name, sign));
    },
  };
}
