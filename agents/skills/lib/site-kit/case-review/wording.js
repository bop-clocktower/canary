// wording -- how case review reads text: tidying, filler and word sets.
//
// ES builtins only. Other programs import these rules, so nothing here may
// assume a browser or Node.

/**
 * A string, trimmed; anything else is blank.
 * @param {unknown} v
 */
export const text = (v) => (typeof v === 'string' ? v.trim() : '');

const LEADING = /^(?:[,;:!?"'()[\]{}]|\.(?!\d))+/;
// The lookbehind starts a match only at the head of a run. Without it, a long
// run of dots inside a word is retried from every dot.
const TRAILING = /(?<![.,;:!?"'()[\]{}])[.,;:!?"'()[\]{}]+$/;

/**
 * Lower-case words without sentence punctuation at their ends. Signs that
 * carry meaning stay: "-5" is not "5", "<10" is not "10", ".5" is not "5".
 * @param {unknown} v
 */
const words = (v) =>
  text(v)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .split(/\s+/)
    .map((w) => w.replace(LEADING, '').replace(TRAILING, ''))
    .filter(Boolean);

/** @param {unknown} v */
export const tidy = (v) => words(v).join(' ');

/** Phrases that say a step worked, not what to look for. Whole text only. */
const FILLER = new Set([
  'works',
  'works as expected',
  'as expected',
  'works fine',
  'ok',
  'okay',
  'pass',
  'passes',
  'passed',
  'success',
  'successful',
  'fine',
  'good',
  'correct',
  'done',
  'yes',
  'tbd',
  'tbc',
  'todo',
  'same as above',
  'see above',
]);

const NOTHING = new Set(['n/a', 'na', 'none']);

/** @param {unknown} v */
export const isFiller = (v) => FILLER.has(tidy(v));

/**
 * "N/A", "none" or no letter or digit at all: the same as a blank cell.
 * @param {unknown} v
 */
export const isNothing = (v) =>
  text(v) !== '' &&
  (NOTHING.has(tidy(v)) || !/[\p{L}\p{N}]/u.test(/** @type {string} */ (v)));

// "on" is not here: "turn on" and "turn off" are different cases. Neither are
// negations, which reverse what a case tests.
const STOP = new Set(
  (
    'a an and are as at be been by for i in is it its of or that the then ' +
    'this to was were with you your'
  ).split(' '),
);

/** Words no other word may be trimmed to: "noted" is not "not". */
const KEPT = new Set(['not', 'no', 'on']);

/**
 * Trims simple English endings, so click, clicks and clicked are one word.
 * @param {string} word
 */
function stem(word) {
  if (!/^[a-z']+$/.test(word)) return word;
  let s = word.replace(/ies$/, 'y');
  const cut = s.replace(/(?:ing|(?<!e)ed|es|s)$/, '');
  if (cut.length >= 3 && /[aeiouy]/.test(cut)) s = cut;
  s = s.replace(/e$/, '').replace(/([^aeiou])\1$/, '$1');
  return KEPT.has(s) && s !== word ? `${s}e` : s;
}

/**
 * The meaningful words of several texts: stem -> the word as first written.
 * @param {...unknown} texts
 */
export function wordSet(...texts) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const w of texts.flatMap(words)) {
    const s = stem(w);
    if (!STOP.has(w) && !found.has(s)) found.set(s, w);
  }
  return found;
}

// Not "select": a tester can see that something is selected.
const INPUT_VERBS = new Set(['click', 'press', 'tap', 'type', 'enter']);

/**
 * "Click Save" -> "Save is clicked": true when the result only says the click,
 * tap or typing happened. "Click Close dialog" -> "Dialog closes" is false: it
 * names something to see.
 * @param {unknown} action
 * @param {unknown} expected
 */
export function repeatsAction(action, expected) {
  const [verb] = words(action);
  if (!INPUT_VERBS.has(verb)) return false;
  const did = wordSet(action);
  const saw = wordSet(expected);
  return saw.has(stem(verb)) && [...saw.keys()].every((s) => did.has(s));
}
