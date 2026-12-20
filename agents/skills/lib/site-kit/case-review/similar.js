// similar -- which cases are the same, or close enough to look at together.

import { text, tidy, wordSet } from './wording.js';

/** Share of words two cases have in common before they count as similar. */
export const CUTOFF = 0.8;

/** Below this many words, one word decides the score: compare titles only. */
const MIN_WORDS = 4;

const parts = (c) => [
  c.title,
  ...c.steps.flatMap((s) => [s.action, s.expected]),
  c.expected,
];

/** One case, read once: `key` is equal only for the same case. */
export function profile(c) {
  const all = parts(c);
  return {
    blank: all.every((t) => text(t) === ''),
    key: JSON.stringify(all.map(tidy)),
    title: tidy(c.title),
    words: wordSet(...all),
    sorted: tidy(all.map(text).join(' ')).split(' ').sort().join(' '),
  };
}

/** Shared words over distinct words, 0 to 1. */
export function score(a, b) {
  let shared = 0;
  for (const w of a.keys()) if (b.has(w)) shared += 1;
  const distinct = a.size + b.size - shared;
  return distinct === 0 ? 0 : shared / distinct;
}

/** True when two profiles are worth showing side by side. */
export function resembles(a, b, cutoff = CUTOFF) {
  if (a.title !== '' && a.title === b.title) return true;
  const [small, large] = [a.words.size, b.words.size].sort((x, y) => x - y);
  if (small < MIN_WORDS || small / large < cutoff) return false;
  return score(a.words, b.words) >= cutoff;
}

/**
 * Groups of positions; each later case joins the first group whose FIRST case
 * it matches, so a chain of likenesses cannot join unrelated cases.
 */
function groupBy(positions, matches) {
  const groups = [];
  for (const i of positions) {
    const home = groups.find(([head]) => matches(head, i));
    if (home) home.push(i);
    else groups.push([i]);
  }
  return groups;
}

/** {same, similar}: groups of two or more. A repeat stands behind its first. */
export function findGroups(profiles) {
  const byKey = new Map();
  profiles.forEach((p, i) => {
    if (p.blank) return;
    byKey.set(p.key, [...(byKey.get(p.key) ?? []), i]);
  });
  const same = [...byKey.values()];
  const similar = groupBy(
    same.map(([first]) => first),
    (a, b) => resembles(profiles[a], profiles[b]),
  );
  const many = (g) => g.length > 1;
  return { same: same.filter(many), similar: similar.filter(many) };
}

/** True when only the order of the words differs. */
export const reordered = (a, b) => a.sorted === b.sorted;

/** The words only one of two profiles has, as they were written. */
export function difference(a, b) {
  const only = (x, y) => [...x].filter(([s]) => !y.has(s)).map(([, w]) => w);
  return { first: only(a.words, b.words), other: only(b.words, a.words) };
}
