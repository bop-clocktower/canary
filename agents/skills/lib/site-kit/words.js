// words -- counts, lists and names as a reader sees them (#1151). No DOM here.
//
// One place, so the band, the suites and the attention list say the same thing
// the same way. The rules that decide what is true stay in model.js.

/** @param {number} n */
export const num = (n) => n.toLocaleString('en-US');

/**
 * "1 suite", "3 suites".
 * @param {number} n
 * @param {string} one
 * @param {string} [many]
 */
export const count = (n, one, many = `${one}s`) =>
  `${num(n)} ${n === 1 ? one : many}`;

/**
 * "a", "a and b", "a, b and c"; past `most`, "a, b and 4 more". One name over
 * is printed: "1 more" would take the same room and say less.
 * @param {string[]} words
 * @param {number} [most]
 */
export function list(words, most = Infinity) {
  const shown =
    words.length > most + 1
      ? [...words.slice(0, most), `${words.length - most} more`]
      : words;
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** @param {string} text */
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A slug as words: "critical-areas" is "Critical areas".
 * @param {string} slug
 */
export const title = (slug) => capital(slug.replaceAll('-', ' '));

/** @type {Record<string, string>} */
const AGAINST = {
  live: 'a live system',
  'fake-backend': 'a fake backend',
  mocked: 'mocks',
  unknown: 'unknown',
};

/**
 * What a run ran against, in words; `unknown` is said, not hidden.
 * @param {string[]} labels
 */
export const against = (labels) => list(labels.map((l) => AGAINST[l]));
