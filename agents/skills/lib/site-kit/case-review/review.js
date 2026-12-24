// review -- advice on manual test cases, for a person to act on or ignore.
//
// The one entry point other programs call (`canary-test-cli/case-review`).
// Advice only: no score and no verdict (ADR 0054). Every note names its case
// and step and says what is missing.

import { isFiller, isNothing, repeatsAction, text } from './wording.js';
import { difference, findGroups, profile, sameWords } from './similar.js';

/** @import { Advice, Case, Step } from './review.d.mts' */
/** @import { Difference, FullCase, FullStep, Note, Profile } from '../../case-review.types.d.mts' */

/**
 * A row with no action and only "N/A" or "-" is a blank row (C9).
 * @param {Partial<Step> | null | undefined} s
 * @returns {FullStep}
 */
function completeStep(s) {
  const action = text(s?.action);
  const expected = text(s?.expected);
  return { action, expected: !action && isNothing(expected) ? '' : expected };
}

/**
 * A case with every field present; only a string counts as text.
 * @param {Partial<Case> | null | undefined} c
 * @returns {FullCase}
 */
const complete = (c) => ({
  row: c?.row,
  title: text(c?.title),
  expected: text(c?.expected),
  steps: (Array.isArray(c?.steps) ? c.steps : []).map(completeStep),
});

/** @param {string} said */
const vague = (said) => `"${said}" doesn't say what to look for.`;

/**
 * The note an expected result earns on its own, or null.
 * @param {FullStep} step
 * @param {number} n
 */
function resultNote(step, n) {
  // Only the end of the case needs a result, so `endNotes` judges "N/A".
  if (isNothing(step.expected)) return null;
  if (isFiller(step.expected)) return `Step ${n}: ${vague(step.expected)}`;
  if (repeatsAction(step.action, step.expected))
    return `Step ${n}: "${step.expected}" only repeats the step. Say what the tester should see.`;
  return null;
}

/**
 * @param {FullStep[]} steps
 * @returns {Note[]}
 */
function stepNotes(steps) {
  return steps.flatMap((s, i) => {
    const n = i + 1;
    /** @type {Note[]} */
    const notes = [];
    if (s.expected && !s.action)
      notes.push({
        rule: 'blank-step',
        step: n,
        message: `Step ${n} has an expected result but no action.`,
      });
    const message = resultNote(s, n);
    if (message) notes.push({ rule: 'filler-expected', step: n, message });
    return notes;
  });
}

/**
 * @param {string} expected
 * @returns {Note}
 */
const vagueWhole = (expected) => ({
  rule: 'filler-expected',
  message: `Expected result: ${vague(expected)}`,
});

/**
 * How the case ends: the one place an expected result is needed (C4, C9).
 * @param {FullCase} c
 * @param {number} last
 * @param {boolean} withoutExpected
 * @returns {Note[]}
 */
function endNotes({ steps, expected }, last, withoutExpected) {
  const end = steps[last].expected;
  if (isFiller(expected) || (isNothing(expected) && !end))
    return [vagueWhole(expected)];
  if (expected && !isNothing(expected)) return [];
  if (isNothing(end))
    return [
      {
        rule: 'filler-expected',
        step: last + 1,
        message: `Step ${last + 1}: ${vague(end)}`,
      },
    ];
  if (end || withoutExpected) return [];
  return [
    {
      rule: 'no-final-expected',
      step: last + 1,
      message: 'Ends without saying what should happen.',
    },
  ];
}

/**
 * @param {FullCase} c
 * @param {boolean} withoutExpected
 * @returns {Note[]}
 */
function caseNotes(c, withoutExpected) {
  const last = c.steps.reduce(
    (at, s, i) => (s.action || s.expected ? i : at),
    -1,
  );
  if (last === -1)
    return [
      {
        rule: 'no-steps',
        message: 'No steps. Add what the tester should do.',
      },
      ...(isFiller(c.expected) ? [vagueWhole(c.expected)] : []),
    ];
  return [...stepNotes(c.steps), ...endNotes(c, last, withoutExpected)];
}

const MAX_LISTED = 5;

/**
 * Up to five of them, then how many were left out.
 * @param {string[]} items
 */
function listed(items) {
  if (items.length === 0) return 'nothing';
  const more = items.length - MAX_LISTED;
  const shown = items.slice(0, MAX_LISTED).join(', ');
  return more > 0 ? `${shown} and ${more} more` : shown;
}

/**
 * @param {Profile} a
 * @param {Profile} b
 * @param {Difference} differs
 */
function differenceText(a, b, { first, other }) {
  if (sameWords(a, b))
    return a.spoken === b.spoken
      ? 'Same words, laid out differently.'
      : 'Same words in a different order.';
  if (first.length + other.length === 0)
    return 'Only small wording differences.';
  const label =
    first.length <= 1 && other.length <= 1 ? 'Only difference' : 'Differences';
  return `${label}: ${listed(first)} / ${listed(other)}.`;
}

/** @param {string} s */
const capital = (s) => s[0].toUpperCase() + s.slice(1);

const WORDING = {
  'same-case': { one: 'Same as', many: 'are the same as' },
  'same-title': { one: 'Same title as', many: 'have the same title as' },
};

/**
 * One note for a whole group, filed under its second case.
 * @param {keyof typeof WORDING} rule
 * @param {number[]} group
 * @param {(i: number) => string} nameOf
 * @param {Profile[]} profiles
 * @returns {Advice}
 */
function groupNote(rule, group, nameOf, profiles) {
  const [first, ...others] = group;
  const { one, many } = WORDING[rule];
  const compare = rule === 'same-title';
  const pair = others.length === 1;
  const said = pair
    ? `${one} ${nameOf(first)}.`
    : `${capital(listed(others.map(nameOf)))} ${many} ${nameOf(first)}.`;
  if (!compare) return { rule, cases: group, message: said };
  const head = profiles[first];
  const differs = others.map((i) => difference(head, profiles[i]));
  const how = pair
    ? ` ${differenceText(head, profiles[others[0]], differs[0])}`
    : '';
  return { rule, cases: group, differs, message: said + how };
}

/**
 * Reviews cases. Never throws on an incomplete case: that is what it is for.
 * `withoutExpected` says the source had no expected results at all, so their
 * absence is not worth a note per case.
 * @param {Array<Partial<Case> | null | undefined>} cases
 * @param {{ withoutExpected?: boolean }} [options]
 * @returns {{ reviewed: number, advice: Advice[] }}
 */
export function reviewCases(cases, { withoutExpected = false } = {}) {
  const read = cases.map(complete);
  const profiles = read.map(profile);
  const nameOf = (/** @type {number} */ i) =>
    read[i].row == null ? `case ${i + 1}` : `row ${read[i].row}`;
  const { same, sameTitle } = findGroups(profiles);
  /** @type {(rule: keyof typeof WORDING, groups: number[][]) => Advice[]} */
  const grouped = (rule, groups) =>
    groups.map((g) => groupNote(rule, g, nameOf, profiles));
  const advice = [
    ...read.flatMap((c, i) =>
      caseNotes(c, withoutExpected).map((n) => ({ ...n, cases: [i] })),
    ),
    ...grouped('same-case', same),
    ...grouped('same-title', sameTitle),
  ];
  const stepOf = (/** @type {Advice} */ { step }) =>
    step ?? Number.MAX_SAFE_INTEGER;
  const filedUnder = (/** @type {Advice} */ { cases: at }) => at[1] ?? at[0];
  return {
    reviewed: cases.length,
    advice: advice.sort(
      (a, b) => filedUnder(a) - filedUnder(b) || stepOf(a) - stepOf(b),
    ),
  };
}
