// hardening/text -- the one place a skill makes untrusted text safe to print
// (ADR 0051, #1906).
//
// Paths, test titles, ledger rows, git output and parse errors are text a
// hostile branch controls. Before any of it reaches a terminal, a CI log, a
// JSON value for people or Markdown it passes through `plain` or `md`, so a
// value can never add a line, emit a terminal escape, hide or reorder text,
// forge a table cell, link or mention, or flood the output.
//
// The policy is the output-sink audit's (docs/changes/audit-output-sinks/
// report.md, "Recommended character policy"), in this order, so no step
// depends on a character an earlier step should have removed:
//
//   1. strip ANSI: CSI, OSC (to BEL, ST or a line end) and other ESC, in
//      ESC and C1 form
//   2. every \p{Cc} (C0, DEL, C1) and \p{Zl}/\p{Zp} becomes a space
//   3. every \p{Cf} is deleted: bidi, U+061C, U+200B-D, U+2060-4, U+FEFF,
//      U+00AD and the tag characters; U+180E is listed too, since it is Cf
//      or Zs depending on the engine's Unicode version
//   4. whitespace collapsed and trimmed, then clamped by code point
//
// A format character is deleted rather than spaced so a word that a ZWJ or
// ZWNJ joins stays one word. `md` adds its escapes after step 3, so nothing it
// inserts is ever stripped, and no breaker depends on an input U+200B.
//
// Source stays ASCII: every special character is written as an escape.
//
// The repo scripts' CI annotations use this `plain` too, through
// scripts/lib/workflow-command.mjs (#1997), so a change here also changes
// what reaches the GitHub Checks UI.

/** Default clamp, in code points. A skill passes its own as `max`. */
export const MAX_TEXT = 200;

// CSI (ESC [ or U+009B, params, final), OSC (ESC ] or U+009D, ended by BEL,
// ESC \ or U+009C, or cut at a line end so an unterminated one cannot hide
// the lines after it; #2011), then any other ESC sequence (ESC c, ESC 7)
// including its nF intermediates 0x20-0x2F and final byte (ESC ( B, ESC # 8;
// #2005).
const ANSI =
  /(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|(?:\u001b\]|\u009d)[^\u0007\u001b\u009c\n\r]*(?:\u0007|\u001b\\|\u009c)?|\u001b[ -/]*[0-~]?/g;

const BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
const FORMAT = /[\p{Cf}\u180e]/gu;

// Markdown metacharacters that can start emphasis, code, a link, a heading,
// raw HTML, a table cell or an entity mid-line (canary-batgirl's set, #1782).
const MD_META = /[\\`*_[\]()#+!|<>~{}&]/g;

// GFM extended autolinks need no metacharacter: a scheme URL, a `www.` host
// or a bare email links on its own, and an `@user` notifies on GitHub. Each
// trigger is defanged with escaped brackets, as security reports write them
// (`https[:]//`, `www[.]`, `a[@]b`), so the value still reads but never links.
// They run after MD_META, so the brackets they add are not escaped twice.
/** @type {Array<[RegExp, string]>} */
const AUTOLINKS = [
  [/:\/\//g, '\\[:\\]//'],
  [/\b(www)\./gi, '$1\\[.\\]'],
  [/@/g, '\\[@\\]'],
];

/**
 * @param {string} text
 * @param {number} max
 */
function clamp(text, max) {
  const points = [...text];
  if (points.length <= max) return text;
  return points.slice(0, Math.max(0, max - 3)).join('') + '...';
}

/**
 * One line of inert text: no escape sequence, no control or format
 * character, no line break, at most `max` code points.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function plain(value, max = MAX_TEXT) {
  const text = String(value ?? '')
    .replace(ANSI, '')
    .replace(BREAKING, ' ')
    .replace(FORMAT, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clamp(text, max);
}

/**
 * `plain`, then Markdown-escaped and autolink-, mention- and issue-reference-
 * defanged (`#` is in MD_META), for any value that lands in Markdown. Clamped
 * before escaping, so an escape is never cut in half.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function md(value, max = MAX_TEXT) {
  let text = plain(value, max).replace(MD_META, '\\$&');
  for (const [trigger, defanged] of AUTOLINKS) {
    text = text.replace(trigger, defanged);
  }
  return text;
}
