// match -- which of the trial run's cases are the lifted test, and what they
// say about it.
//
// A marker is released only on a case that is certainly the lifted test's own.
// Two things make a case doubtful, and a doubtful case never releases:
//
//   file   the report names a path relative to wherever the runner started
//          (`tests/test_orders`), and another test file ends the same way
//   class  the case is a pytest method, and the trial did not record which
//          class the lifted test is in
//
// pytest's default JUnit report names no file at all, only a dotted
// `tests.test_orders.TestRefund`: the module and the classes run together, so
// they are split against the row's own file (#2084).

import { PY_EXT } from './markers.mjs';
import { testFiles } from './scan.mjs';

/** @typedef {import('./results.mjs').Case} Case */

/** pytest rows are compared in pytest's dotted form, every other row as a path. */
const sepOf = (file) => (PY_EXT.test(file) ? '.' : '/');

/** `./tests/a/test_x.py` -> `tests.a.test_x` under '.', `tests/a/test_x.py` under '/'. */
function normal(p, sep) {
  const path = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
  return sep === '/' ? path : path.replace(/\.py$/, '').replace(/\//g, '.');
}

/** Does `outer` end in the whole of `inner`? */
const nests = (outer, inner, sep) =>
  inner !== '' && outer.endsWith(`${sep}${inner}`);
const related = (a, b, sep) => a === b || nests(a, b, sep) || nests(b, a, sep);

/** The longest tail of whole segments `a` and `b` share. */
function sharedTail(a, b, sep) {
  const [x, y] = [a.split(sep), b.split(sep)];
  let n = 0;
  while (n < x.length && x.at(-1 - n) === y.at(-1 - n)) n += 1;
  return n ? x.slice(-n).join(sep) : '';
}

/**
 * What else in the suite `file` could be mistaken for, recorded by the trial:
 * the longest path tail it shares with another test file, and the files whose
 * whole path ends in it, or it in theirs.
 *
 * @param {string} file
 * @param {string[]} files every test file in the suite
 */
export function twinsOf(file, files) {
  const sep = sepOf(file);
  const own = normal(file, sep);
  const others = files.filter((f) => f !== file).map((f) => normal(f, sep));
  const tails = others.map((o) => sharedTail(own, o, sep));
  return {
    tail: tails.reduce((a, b) => (b.length > a.length ? b : a), ''),
    nested: others.filter((o) => related(own, o, sep)),
  };
}

/** `twinsOf` over every test file under `repo`, listed once. */
export function twinFinder(repo) {
  const files = testFiles(repo);
  return (file) => twinsOf(file, files);
}

/** Does this case's document also name `file` in full, or a class in it? */
const names = (cases, c, file, sep) =>
  cases.some((o) => {
    const at = o.file ? normal(o.file, sep) : (o.classname ?? '');
    return o.doc === c.doc && (at === file || at.startsWith(`${file}.`));
  });

const NO_TWINS =
  'the run names only part of its path, and this trial did not record which other test files match it: open a new trial';

/**
 * Why a case reported at `at` may belong to another file, or ''. The row's
 * exact path is still doubtful when a longer path ends in it: a runner started
 * in `api/` reports `api/tests/test_x.py` as `tests/test_x`. It is settled when
 * the same document names that longer path in full.
 */
function fileDoubt(row, c, at, cases) {
  const sep = sepOf(row.file);
  const own = normal(row.file, sep);
  if (!row.twins) return at === own ? '' : NO_TWINS;
  const { tail, nested } = row.twins;
  const why = `the run names its file only as "${at}", which another test file also matches`;
  if (nests(own, at, sep))
    return tail === at || nests(tail, at, sep) ? why : '';
  const rival = (n) =>
    at === own
      ? nests(n, at, sep) && !names(cases, c, n, sep)
      : related(n, at, sep);
  return nested.some(rival) ? why : '';
}

const NO_CLASS =
  'the case is in a class, and this trial did not record which class the test is in: open a new trial';

const SAME_NAME =
  'a test of the same name in another class of the file is still skipped, and the ledger row does not say which it is for';

/** The classes a pytest `classname` names after its module `at`. */
function classesUnder(classname, at) {
  if (classname === at) return [];
  const rest = classname.startsWith(`${at}.`)
    ? classname.slice(at.length + 1)
    : classname;
  return rest.split('.').filter(Boolean);
}

/** Every way to read a case as "in the row's file, under these classes". */
function placements(row, { file, classname = '' }) {
  const own = normal(row.file, '.');
  const parts = classname.split('.');
  const readings = file
    ? [normal(file, '.')].map((at) => ({
        at,
        classes: classesUnder(classname, at),
      }))
    : parts.map((_, i) => ({
        at: parts.slice(0, parts.length - i).join('.'),
        classes: parts.slice(parts.length - i),
      }));
  return readings.filter((p) => related(p.at, own, '.'));
}

/** `test_total`, or one parametrized case of it: `test_total[1-EUR]`. */
const isCaseOf = (name, test) =>
  name === test || (name.startsWith(`${test}[`) && name.endsWith(']'));

/** The reading of a case that puts it in the row's own class, if one does. */
function placeOf(row, c) {
  const found = placements(row, c);
  if (!Array.isArray(row.within)) return { place: found[0], known: false };
  const within = row.within.join('.');
  const own = found.find((p) => p.classes.join('.') === within);
  return { place: own ?? found[0], known: true, own: Boolean(own) };
}

/** Why a case that carries the row's name may not be the row's own, or ''. */
function caseDoubt(row, c, { place, known, own }, cases) {
  if (known && !own) return SAME_NAME;
  if (!known && place.classes.length) return NO_CLASS;
  return fileDoubt(row, c, place.at, cases);
}

/**
 * A pytest row's cases: same file, same class. A same-named test in another
 * class is a look-alike, except when it is skipped: the ledger row names no
 * class, so releasing this test would drop the row that may be the other's.
 */
function pytestCases(row, cases) {
  return cases.flatMap((c) => {
    const found = placeOf(row, c);
    if (!found.place) return [];
    // pytest-rerunfailures writes a failed attempt as one more bare
    // <testcase>: two passes for one test are a retry, not a pass.
    const outcome = c.outcome === 'pass' && c.repeated ? 'flaky' : c.outcome;
    const name = c.titlePath.at(-1) ?? '';
    const exact =
      isCaseOf(name, row.test) &&
      (!found.known || found.own || outcome === 'skipped');
    return [
      {
        outcome,
        exact,
        near: name.includes(row.test),
        doubt: exact ? caseDoubt(row, c, found, cases) : '',
      },
    ];
  });
}

/** Any other row's cases: same file, its title a whole segment of the path. */
function titledCases(row, cases) {
  const own = normal(row.file, '/');
  return cases
    .map((c) => ({ c, at: normal(c.file, '/') }))
    .filter(({ at }) => related(at, own, '/'))
    .map(({ c, at }) => ({
      outcome: c.outcome,
      exact: c.titlePath.includes(row.test),
      near: c.titlePath.some((t) => t.includes(row.test)),
      doubt: fileDoubt(row, c, at, cases),
    }));
}

/** The worst outcome among a row's cases: a fail outranks a flake outranks a skip. */
function worst(cases) {
  for (const o of ['fail', 'flaky', 'skipped'])
    if (cases.some((c) => c.outcome === o)) return o;
  return 'pass';
}

/** No case is the row's own: a look-alike may hold it back, never release it. */
function judgeNear(cases) {
  const near = cases.filter((c) => c.near);
  const outcome = worst(near);
  return outcome === 'pass'
    ? { outcome: 'missing', cases: 0 }
    : { outcome, cases: near.length };
}

/**
 * The outcome for one lifted row, from the cases that carry its title as a
 * whole segment (for pytest: its name, or any parametrized case of it). Every
 * one of them must have passed. When none does, cases whose title merely
 * CONTAINS it (the ledger's looser matching rule) may only demote: a failing,
 * flaky or skipped look-alike keeps the row quarantined, but a passing one is
 * a sibling (`adds item twice` for a lifted `adds item`), not proof the lifted
 * test ran, so the row is `missing`.
 *
 * A row whose only evidence is doubtful is `missing` too, with `why`.
 *
 * @param {{test: string, file: string, within?: string[],
 *          twins?: {tail?: string, nested?: string[]}}} row
 * @param {Case[]} cases
 * @returns {{outcome: string, cases: number, why?: string}} pass, fail, flaky,
 *   skipped or missing
 */
export function judge(row, cases) {
  const mine = (PY_EXT.test(row.file) ? pytestCases : titledCases)(row, cases);
  const exact = mine.filter((c) => c.exact);
  if (!exact.length) return judgeNear(mine);
  const sure = exact.filter((c) => !c.doubt);
  const outcome = worst(sure);
  if (outcome !== 'pass') return { outcome, cases: sure.length };
  // A sure pass outweighs a doubtful pass, never a doubtful anything else.
  const doubtful = exact.find(
    (c) => c.doubt && !(sure.length && c.outcome === 'pass'),
  );
  if (doubtful) return { outcome: 'missing', cases: 0, why: doubtful.doubt };
  return { outcome, cases: sure.length };
}
