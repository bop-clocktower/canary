// notes -- what the review page says about a review, in words (#1884 phase 3).
// No browser globals, so it is tested in plain Node beside the rules.

import { reviewCases } from './review.js';

/** @import { Advice, Case } from './review.d.mts' */
/** @typedef {{ at: number, name: string, notes: string[] }} Group */

/** How many rules run; a test counts the `Rule` union in review.d.mts. */
export const CHECKS = 6;
const SETUP = new Set(['no-steps', 'blank-step', 'no-final-expected']);
/**
 * "1 case", "2 cases".
 * @param {number} n
 * @param {string} one
 * @param {string} [many]
 */
export const plural = (n, one, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * `written` (with any draft already in its place) first, then the file's
 * cases, reviewed together so duplicates across them are found (P9). A file
 * with no expected column loses only its own no-final-expected notes.
 *
 * @param {Case[]} written
 * @param {{ cases?: Case[], withoutExpected?: boolean } | null} [file]
 */
export function reviewAll(written, file) {
  const cases = [...written, ...(file?.cases ?? [])];
  const { reviewed, advice } = reviewCases(cases);
  const fromFile = (/** @type {Advice} */ a) => a.cases[0] >= written.length;
  const kept = file?.withoutExpected
    ? advice.filter((a) => !(a.rule === 'no-final-expected' && fromFile(a)))
    : advice;
  return { reviewed, advice: kept };
}

/**
 * While the case at `draft` is still being written, its notes about what it
 * lacks wait for "Add case" (C12). Every other note stays. No draft, no change.
 *
 * @param {Advice[]} advice
 * @param {number | undefined} draft
 */
export const draftAdvice = (advice, draft) =>
  advice.filter(
    (a) => !(a.cases.length === 1 && a.cases[0] === draft && SETUP.has(a.rule)),
  );

/**
 * Counts before notes (C8): "42 cases reviewed, 3 rows couldn't be read."
 * @param {number} reviewed
 * @param {number} [unread]
 */
export function countsLine(reviewed, unread = 0) {
  const counted = `${plural(reviewed, 'case')} reviewed`;
  if (unread === 0) return `${counted}.`;
  return `${counted}, ${plural(unread, 'row')} couldn't be read.`;
}

/**
 * The counts, and when there is nothing to list, why that is not a pass.
 * Zero cases is never "no problems".
 * @param {number} reviewed
 * @param {number} unread
 * @param {number} notes
 */
export function summaryLine(reviewed, unread, notes) {
  if (reviewed === 0)
    return 'Nothing was reviewed. Write a case or open a file.';
  const counts = countsLine(reviewed, unread);
  if (notes > 0) return counts;
  return (
    `${counts} No notes from ${CHECKS} checks. ` +
    'Cases reworded to say the same thing are not looked for.'
  );
}

/**
 * The label reviewCases uses in its notes ("case 2", "row 14"), capitalised,
 * then the ID and title, so "Same title as case 2" can be traced to a heading.
 *
 * @param {Partial<Case>} c
 * @param {number} i
 */
export function caseName(c, i) {
  const label = c.row == null ? `Case ${i + 1}` : `Row ${c.row}`;
  const named = [c.id?.trim(), c.title?.trim()].filter(Boolean).join(' ');
  return named ? `${label} · ${named}` : label;
}

/**
 * Notes grouped under the case reviewCases files them under (P10), in order.
 *
 * @param {Partial<Case>[]} cases
 * @param {{ cases: number[], message: string }[]} advice
 */
export function byCase(cases, advice) {
  /** @type {Map<number, Group>} */
  const groups = new Map();
  for (const a of advice) {
    const at = a.cases[1] ?? a.cases[0];
    if (!groups.has(at))
      groups.set(at, { at, name: caseName(cases[at], at), notes: [] });
    /** @type {Group} */ (groups.get(at)).notes.push(a.message);
  }
  return [...groups.values()];
}

/**
 * One line when the file has no expected-result column (C10).
 * @param {string} name
 */
export const withoutExpectedLine = (name) =>
  `${name} has no expected-result column, so missing results are not noted.`;
