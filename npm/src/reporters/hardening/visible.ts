// GENERATED FILE — DO NOT EDIT.
// Verbatim copy of ts/src/core/hardening/visible.ts, mirrored into this CommonJS
// package by scripts/sync-gate-result.mjs because the staged engine bundle is
// ESM and unavailable at test time. Edit the engine source and re-run:
//   node scripts/sync-gate-result.mjs
// `npm test` verifies this copy has not drifted (--check runs as pretest).

/**
 * hardening/visible -- untrusted text for an operator (ADR 0051, #1966).
 *
 * MUST CHANGE TOGETHER with agents/skills/lib/hardening/visible.mjs; the
 * corpus test holds the two to the same bytes (see ./text.ts).
 *
 * `visible` is for diagnostics: a value the operator should still see was
 * odd. Nothing is dropped; every \p{C} and line/paragraph separator is shown
 * as `\xHH` / `\u{H}`, as ts/src/critical-areas/show-path.ts#showPath does.
 */

const INVISIBLE = /[\p{C}\p{Zl}\p{Zp}\u180e]/gu;

/** `\xHH` up to U+00FF, `\u{H...}` above: the code point, not UTF-16 units. */
const escapeCodePoint = (c: string): string => {
  const cp = c.codePointAt(0) ?? 0;
  const hex = cp.toString(16);
  return cp <= 0xff ? `\\x${hex.padStart(2, '0')}` : `\\u{${hex}}`;
};

/**
 * Untrusted text as terminal-safe text that still shows every character.
 * Quoted by default, with `\` and `"` escaped first, so a literal `\x1b` in
 * the input cannot pass for an escape and a value cannot pass for two.
 * `{quote: false}` escapes a whole line in place.
 */
export function visible(
  value: unknown,
  { quote = true }: { quote?: boolean } = {},
): string {
  const text = String(value ?? '');
  if (!quote) return text.replace(INVISIBLE, escapeCodePoint);
  const shown = text
    .replace(/[\\"]/g, '\\$&')
    .replace(INVISIBLE, escapeCodePoint);
  return `"${shown}"`;
}
