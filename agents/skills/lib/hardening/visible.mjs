// hardening/visible -- untrusted text for an operator (ADR 0051, #1906).
//
// `visible` is for diagnostics: a refused path or argument the operator should
// still see was odd. Nothing is dropped; every \p{C} and line/paragraph
// separator is shown as `\xHH` / `\u{H}`. It ports katana's `visible()` and
// ts/src/critical-areas/show-path.ts#showPath, the two helpers the output-sink
// audit found passing every terminal class (skills cannot import ts/src).

const INVISIBLE = /[\p{C}\p{Zl}\p{Zp}\u180e]/gu;

/** `\xHH` up to U+00FF, `\u{H...}` above: the code point, not UTF-16 units. */
const escapeCodePoint = (/** @type {string} */ c) => {
  const cp = c.codePointAt(0) ?? 0;
  const hex = cp.toString(16);
  return cp <= 0xff ? `\\x${hex.padStart(2, '0')}` : `\\u{${hex}}`;
};

/**
 * Untrusted text as terminal-safe text that still shows every character.
 * Quoted by default, with `\` and `"` escaped first, so a literal `\x1b` in
 * the input cannot pass for an escape and a value cannot pass for two.
 * `{quote: false}` escapes a whole line in place, as katana does.
 *
 * @param {unknown} value
 * @param {{quote?: boolean}} [options]
 * @returns {string}
 */
export function visible(value, { quote = true } = {}) {
  const text = String(value ?? '');
  if (!quote) return text.replace(INVISIBLE, escapeCodePoint);
  const shown = text
    .replace(/[\\"]/g, '\\$&')
    .replace(INVISIBLE, escapeCodePoint);
  return `"${shown}"`;
}
