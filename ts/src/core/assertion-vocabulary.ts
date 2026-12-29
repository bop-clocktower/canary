/**
 * What an assertion line proves: nothing, an absence, a trivial presence, or
 * something. Shared by the vacuity rules and the test inventory's depth tier.
 * Every function reads string-blanked lines.
 */

import { ASSERT_JS, ASSERT_PY } from './static-linter.js';

/**
 * Assertions whose expectation is an ABSENCE. A test built only from these
 * passes identically when the code under test never ran at all -- the
 * `canary-katana` case from #486, where a bare tmpdir exited before the write
 * and `expect(existsSync(...)).toBe(false)` was free.
 */
const ABSENCE_ASSERTION =
  /\.toBe\s*\(\s*(?:false|null|undefined)\s*\)|\.toBeNull\s*\(|\.toBeUndefined\s*\(|\.toBeFalsy\s*\(|\.toHaveLength\s*\(\s*0\s*\)|\.toEqual\s*\(\s*(?:\[\s*\]|\{\s*\})\s*\)|\.not\s*\.\s*to\w+/;
const PY_ABSENCE_ASSERTION =
  /\bassert\s+not\b|\bis\s+None\b|==\s*(?:False|None)\b|==\s*(?:\[\s*\]|\{\s*\})|\bassert\s+len\s*\([^)]*\)\s*==\s*0\b/;

/**
 * A negated absence is a PRESENCE: `.not.toBeNull()`, `.not.toEqual([])`
 * (#1364). The strings here are empty in the source too: blanking turns
 * content into spaces, so `.not.toBe('secret')` does not match.
 */
const NEGATED_ABSENCE =
  /\.not\s*\.\s*(?:(?:toBeNull|toBeUndefined|toBeFalsy)\s*\(\s*\)|toHaveLength\s*\(\s*0\s*\)|to(?:Be|Equal|StrictEqual)\s*\(\s*(?:false|null|undefined|''|""|``|\[\s*\]|\{\s*\})\s*\))/;

/**
 * Any assertion at all -- imported from the linter rather than restated.
 *
 * A local `/\bexpect\s*\(|\bassert\s*[.(]/` was NOT the linter's vocabulary, and
 * the comment claiming it was is how the gap survived: `ASSERT_JS` also knows
 * `should`-style, `.should`, the `toThrow` family, and the
 * `expectX()`/`assertX()` helper convention that the linter's own notes say
 * accounted for 9 of 16 residual findings here. For a suite written in any of
 * those styles the assertion list came out EMPTY, VAC-003's `length > 0` guard
 * short-circuited, and the rule reported nothing while nothing said it could not
 * look -- the silent zero this module exists to prevent, one layer inside it.
 */
const JS_ASSERTION = ASSERT_JS;
const PY_ASSERTION = new RegExp(`${ASSERT_PY.source}|\\bself\\.assert\\w+`);

/** Does this assertion line assert only that something is absent? */
export function isAbsence(line: string, python: boolean): boolean {
  if (python) return PY_ABSENCE_ASSERTION.test(line);
  return ABSENCE_ASSERTION.test(line) && !NEGATED_ABSENCE.test(line);
}

/**
 * A Testing Library query that throws when its element is missing, which makes
 * it a positive observation with no `expect` (#1364). The suffixes are Testing
 * Library's own, so a repository's `getById(1)` is not one. `findBy*` rejects,
 * so it can fail the test only when something waits for it.
 */
const QUERY_SUFFIX =
  '(?:All)?By(?:Role|LabelText|PlaceholderText|Text|DisplayValue|AltText|Title|TestId)\\s*\\(';
const GET_QUERY = new RegExp(`(?<![\\w$])get${QUERY_SUFFIX}`);
const FIND_QUERY = new RegExp(`(?<![\\w$])find${QUERY_SUFFIX}`);
const WAITS = /\b(?:await|return)\b|=>/;

export function isThrowingQuery(line: string): boolean {
  if (GET_QUERY.test(line)) return true;
  // Two linear searches: one `WAITS.*FIND` pattern is quadratic on `=>=>=>`.
  const from = line.search(WAITS);
  return from >= 0 && FIND_QUERY.test(line.slice(from));
}

/**
 * Presence matchers that a value the test built for itself satisfies before the
 * target ever runs. The negated-null forms belong here too: `isAbsence` reads
 * them as presence, so an all-negated test is judged by `presenceOnBystander`.
 */
export const TRIVIAL_PRESENCE_JS =
  /\.toBeDefined\s*\(\s*\)|\.toBeTruthy\s*\(\s*\)|\.not\s*\.\s*(?:toBeNull|toBeUndefined|toBeFalsy)\s*\(\s*\)/;
export const TRIVIAL_PRESENCE_PY =
  /^assert\s+([A-Za-z_][\w.]*?)(?:\s+is\s+not\s+None)?\s*(?:,|$)/;

/**
 * An assertion line that proves only an absence or a trivial presence.
 * Any other `.not` form, `.not.toEqual([])` included, still counts as weak.
 *
 * Exported for the test inventory's depth tier (#957), so "weak" means the same
 * thing there as it does to VAC-003 and the bystander rule.
 */
export function isWeakAssertion(line: string, python: boolean): boolean {
  const t = line.trim();
  if (python)
    return PY_ABSENCE_ASSERTION.test(t) || TRIVIAL_PRESENCE_PY.test(t);
  return ABSENCE_ASSERTION.test(t) || TRIVIAL_PRESENCE_JS.test(t);
}

/** Any recognised assertion, in the vocabulary the linter uses. */
export function isAssertion(line: string, python: boolean): boolean {
  return (python ? PY_ASSERTION : JS_ASSERTION).test(line);
}
