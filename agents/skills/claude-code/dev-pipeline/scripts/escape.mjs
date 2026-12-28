// escape -- dev-pipeline's JSON-shaped extras on top of the shared hardening
// module (#666, ADR 0051).
//
// Every value the brief prints comes from somewhere the pipeline does not
// control: git output, file names (which may hold a newline or an ANSI escape),
// and other skills' findings, which quote source lines. The character policy
// is lib/hardening/text.mjs's `plain` and `md` (#1906), which every renderer
// imports. What stays here is dev-pipeline's own: `cleanDeep` for the JSON
// brief, whose keys can collide once cleaned, and `escapeRegExp`.

import { plain } from '../../../lib/hardening/text.mjs';

/** Clamp for strings inside the JSON brief, which is read by tools, not eyes. */
const MAX_JSON_TEXT = 1000;

/**
 * The first of `key`, `key~2`, `key~3`, ... not already in `taken`. Two keys
 * that differ only by a control character, or past the clamp, clean to the
 * same text; overwriting one with the other would drop or forge a finding.
 */
function uniqueKey(key, taken) {
  if (!taken.has(key)) return key;
  let n = 2;
  while (taken.has(`${key}~${n}`)) n += 1;
  return `${key}~${n}`;
}

/** Keys and values cleaned at the JSON limit; colliding keys all survive. */
function cleanObject(value) {
  const out = new Map();
  const raw = Object.entries(value);
  // Reserve every key that is already clean first, so a suffix minted for a
  // collision can never take the place of a real key spelled `k~2`.
  const taken = new Set(
    raw.map(([k]) => k).filter((k) => plain(k, MAX_JSON_TEXT) === k),
  );
  for (const [k, v] of raw) {
    const cleaned = plain(k, MAX_JSON_TEXT);
    const key = cleaned === k ? k : uniqueKey(cleaned, taken);
    taken.add(key);
    out.set(key, cleanDeep(v));
  }
  return Object.fromEntries(out);
}

/**
 * `plain` applied to every string (keys included) in a JSON-shaped value.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function cleanDeep(value) {
  if (typeof value === 'string') return plain(value, MAX_JSON_TEXT);
  if (Array.isArray(value)) return value.map(cleanDeep);
  if (value === null || typeof value !== 'object') return value;
  return cleanObject(value);
}

/**
 * Escape every regex metacharacter. The pipeline builds no pattern from input
 * text today; any future one must go through here (CodeQL
 * js/incomplete-sanitization).
 *
 * @param {string} text
 * @returns {string}
 */
export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}
