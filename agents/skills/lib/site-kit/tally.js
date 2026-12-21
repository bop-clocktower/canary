// tally -- tests counted into one cell (#1151).
//
// The pass-rate rule, per test: a recovered flake is a pass, and a skipped or
// interrupted test did not run, so it is neither for nor against.

import { ABSENT, ago, suiteKey } from './model.js';

const PASSED = ['passed', 'flaky'];
const NOT_RUN = ['skipped', 'interrupted'];

/** Adds one result to `map` at `key`. */
export function addTo(map, key, test) {
  const cell = map.get(key) ?? { passed: 0, ran: 0 };
  if (!NOT_RUN.includes(test.status)) cell.ran += 1;
  if (PASSED.includes(test.status)) cell.passed += 1;
  map.set(key, cell);
}

export const isFailing = (cell) => cell.passed < cell.ran;

/**
 * {text, state}: "—" is no test at all, "not run" is tests of which none ran.
 * The mark says in text what the color says.
 */
export function cellText(cell) {
  if (!cell) return { text: ABSENT, state: null };
  if (cell.ran === 0) return { text: 'not run', state: 'dark' };
  const failing = isFailing(cell);
  return {
    text: `${cell.passed}/${cell.ran} ${failing ? '✗' : '✓'}`,
    state: failing ? 'failing' : 'passing',
  };
}

/** The keys of a test's `prefix:key` tags, each once; an empty key is none. */
const keysOf = (prefix, test) =>
  new Set(
    test.tags
      .filter((t) => t.startsWith(`${prefix}:`))
      .map((t) => t.slice(prefix.length + 1))
      .filter((key) => key.trim() !== ''),
  );

/** `{key, cell, suites, last}` per tag key seen in the suites' latest runs. */
export function byTag(prefix, suites, now) {
  const cells = new Map();
  const seen = new Map();
  for (const { scope, suite, latest } of suites)
    for (const test of latest.results)
      for (const key of keysOf(prefix, test)) {
        addTo(cells, key, test);
        const at = seen.get(key) ?? { suites: new Set(), last: 0 };
        at.suites.add(suiteKey(scope, suite));
        at.last = Math.max(at.last, latest.finished);
        seen.set(key, at);
      }
  return [...seen].map(([key, at]) => ({
    key,
    cell: cells.get(key),
    suites: at.suites.size,
    last: ago(at.last, now),
  }));
}
