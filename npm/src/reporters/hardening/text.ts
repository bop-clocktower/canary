// GENERATED FILE — DO NOT EDIT.
// Verbatim copy of ts/src/core/hardening/text.ts, mirrored into this CommonJS
// package by scripts/sync-gate-result.mjs because the staged engine bundle is
// ESM and unavailable at test time. Edit the engine source and re-run:
//   node scripts/sync-gate-result.mjs
// `npm test` verifies this copy has not drifted (--check runs as pretest).

/**
 * hardening/text -- the ts/src port of the ADR 0051 character policy (#1966).
 *
 * MUST CHANGE TOGETHER with agents/skills/lib/hardening/text.mjs. ts/src and
 * agents/skills ship separately and cannot import each other (ADR 0051), so
 * this is a deliberate copy, as ADR 0055 keeps its engine/npm pair. The one
 * corpus, agents/skills/test/fixtures/hardening-corpus.json, holds both to the
 * same bytes: ts/test/hardening-corpus.test.ts asserts this module's exact
 * output for every row, and agents/skills/test/hardening-corpus.test.ts the
 * skill module's. A policy change edits both files and the corpus at once.
 *
 * The policy is the output-sink audit's (docs/changes/audit-output-sinks/
 * report.md, "Recommended character policy"), in this order, so no step
 * depends on a character an earlier step should have removed:
 *
 *   1. strip ANSI: CSI, OSC (to BEL, ST or a line end) and other ESC, in
 *      ESC and C1 form
 *   2. every \p{Cc} (C0, DEL, C1) and \p{Zl}/\p{Zp} becomes a space
 *   3. every \p{Cf} is deleted (bidi, U+061C, U+200B-D, U+2060-4, U+FEFF,
 *      U+00AD, tag characters); U+180E too, which is Cf or Zs by engine
 *   4. whitespace collapsed and trimmed, then clamped by code point
 *
 * Source stays ASCII: every special character is written as an escape.
 */

/** Default clamp, in code points. A caller passes its own as `max`. */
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

// GFM extended autolinks and `@user` need no metacharacter; each trigger is
// defanged with escaped brackets, after MD_META so they are not escaped twice.
const AUTOLINKS: Array<[RegExp, string]> = [
  [/:\/\//g, '\\[:\\]//'],
  [/\b(www)\./gi, '$1\\[.\\]'],
  [/@/g, '\\[@\\]'],
];

function clamp(text: string, max: number): string {
  const points = [...text];
  if (points.length <= max) return text;
  return points.slice(0, Math.max(0, max - 3)).join('') + '...';
}

/**
 * One line of inert text: no escape sequence, no control or format
 * character, no line break, at most `max` code points.
 */
export function plain(value: unknown, max = MAX_TEXT): string {
  const text = String(value ?? '')
    .replace(ANSI, '')
    .replace(BREAKING, ' ')
    .replace(FORMAT, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clamp(text, max);
}

// GitHub's legacy `##[name]` and Azure Pipelines' `##vso[area.event]`, both
// read anywhere on a line; Azure warns on a bare `##vso` too (#2129).
const HASH_COMMAND = /##(?=\[|vso)/g;

/**
 * Split every CI runner command prefix in already-inert text (#2053): each
 * adjacent `::` pair (so an odd `:::` run leaves none) and each `##` command.
 * Every pair, since a wrap or chop can move any word to a line start. Run it
 * after `plain` or `visible`, so a deleted character cannot rejoin a pair.
 * Twin of text.mjs's; runner-prefix-corpus.json pins both.
 */
export function splitCommands(text: string): string {
  return text.replace(/:(?=:)/g, ': ').replace(HASH_COMMAND, '## ');
}

/**
 * `splitCommands` for text whose lines are final (#2079): a `::` run is split
 * only where it opens a line, the one place GitHub reads it, so
 * `a.py::test_x` stays as typed. Twin of text.mjs's, pinned by the corpus.
 */
export function splitLineCommands(text: string): string {
  return text
    .replace(/^(?:(?![\r\n\u2028\u2029])[\s\u0085])*::+/gm, (lead) =>
      lead.replace(/:(?=:)/g, ': '),
    )
    .replace(HASH_COMMAND, '## ');
}

/**
 * `plain`, then `splitCommands`: one inert line that may open a CI log line.
 * Clamped first, so the ellipsis never cuts a split pair.
 */
export function logLine(value: unknown, max = MAX_TEXT): string {
  return splitCommands(plain(value, max));
}

/**
 * `plain`, then Markdown-escaped and autolink-, mention- and issue-reference-
 * defanged (`#` is in MD_META). Clamped before escaping, so an escape is never
 * cut in half.
 */
export function md(value: unknown, max = MAX_TEXT): string {
  let text = plain(value, max).replace(MD_META, '\\$&');
  for (const [trigger, defanged] of AUTOLINKS) {
    text = text.replace(trigger, defanged);
  }
  return text;
}
