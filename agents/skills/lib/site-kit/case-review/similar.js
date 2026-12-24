// similar -- which cases repeat another, or share its title.
//
// Only near-certain repeats. Shared wording was measured and dropped: variants
// ("as admin", "as viewer") share more words than real duplicates do. See the
// case review spec, "Why not similar wording", before trying it again.

import { text, tidy, wordSet } from './wording.js';

/** @import { Difference, FullCase, Profile } from '../../case-review.types.d.mts' */

/**
 * Every text of a case, in order. A blank row is not a step.
 * @param {FullCase} c
 */
const parts = (c) => [
  c.title,
  ...c.steps
    .filter((s) => text(s.action) || text(s.expected))
    .flatMap((s) => [s.action, s.expected]),
  c.expected,
];

/**
 * One case, read once: `key` is equal only for the same case.
 * @param {FullCase} c
 * @returns {Profile}
 */
export function profile(c) {
  const all = parts(c);
  const spoken = tidy(all.map(text).join(' '));
  return {
    blank: all.every((t) => text(t) === ''),
    key: JSON.stringify(all.map(tidy)),
    title: tidy(c.title),
    words: wordSet(...all),
    spoken,
    sorted: spoken.split(' ').sort().join(' '),
  };
}

/**
 * Positions grouped by what `keyOf` returns; a blank key is left out.
 * @param {Iterable<number>} positions
 * @param {(i: number) => string} keyOf
 */
function groupBy(positions, keyOf) {
  /** @type {Map<string, number[]>} */
  const groups = new Map();
  for (const i of positions) {
    const key = keyOf(i);
    if (key === '') continue;
    if (groups.has(key)) /** @type {number[]} */ (groups.get(key)).push(i);
    else groups.set(key, [i]);
  }
  return [...groups.values()];
}

/**
 * {same, sameTitle}: groups of two or more, first case first. In `sameTitle`
 * the first of a set of repeats stands for all of them.
 * @param {Profile[]} profiles
 */
export function findGroups(profiles) {
  const same = groupBy(profiles.keys(), (i) =>
    profiles[i].blank ? '' : profiles[i].key,
  );
  const sameTitle = groupBy(
    same.map(([first]) => first),
    (i) => profiles[i].title,
  );
  const many = (/** @type {number[]} */ g) => g.length > 1;
  return { same: same.filter(many), sameTitle: sameTitle.filter(many) };
}

/**
 * True when both hold the same words, in whatever order.
 * @param {Profile} a
 * @param {Profile} b
 */
export const sameWords = (a, b) => a.sorted === b.sorted;

/**
 * The words only one of two profiles has, as they were written.
 * @param {Profile} a
 * @param {Profile} b
 * @returns {Difference}
 */
export function difference(a, b) {
  /** @type {(x: Map<string, string>, y: Map<string, string>) => string[]} */
  const only = (x, y) => [...x].filter(([s]) => !y.has(s)).map(([, w]) => w);
  return { first: only(a.words, b.words), other: only(b.words, a.words) };
}
