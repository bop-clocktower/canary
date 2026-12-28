// hardening/output -- the helpers a skill's printers import, for #1965.
//
// `plain`, `md` and `logLine` are text.mjs's, re-exported unchanged (ADR
// 0051); this file adds `codeSpan`. A renderer imports them from here, in one edge,
// rather than from text.mjs. That is deliberate: every skill that prints
// repository text needs the policy, and the perf gate flags a file imported
// by more than 20 others, so text.mjs (at 15 before #1965) would cross it
// part-way through the migration. One more file would push the gate past its
// absolute ceiling, which an allowance cannot exempt. text.mjs keeps its
// direct importers; new printers come here.
//
// `codeSpan`: a path, branch or commit is shown verbatim in a code span,
// where GitHub renders no link, mention, issue reference or HTML. The one
// way out of a span is a backtick run as long as its fence, so the fence is
// one backtick longer than any run in the value. The value is `plain` first,
// so it cannot add a line, an escape sequence or a hidden character either.
// It generalises canary-unquarantine's lift.mjs#codeSpan.

import { MAX_TEXT, logLine, md, plain } from './text.mjs';

export { logLine, md, plain };
// errors.mjs's two reasons, for a printer whose module has no edge to spare.
export { jsonErrorReason, systemErrorReason } from './errors.mjs';
export { visible } from './visible.mjs';

/**
 * `value` as one inline code span no character inside can close early.
 *
 * @param {unknown} value
 * @param {number} [max] code points kept, as `plain` counts them
 * @returns {string}
 */
export function codeSpan(value, max = MAX_TEXT) {
  const text = plain(value, max);
  const runs = text.match(/`+/g) ?? [];
  const longest = Math.max(0, ...runs.map((r) => r.length));
  // A space keeps a backtick at either end off the fence; CommonMark strips
  // one space from each side of a span, so the value still reads unchanged.
  const pad = longest ? ' ' : '';
  const bar = '`'.repeat(longest + 1);
  return `${bar}${pad}${text}${pad}${bar}`;
}

/**
 * One terminal or fenced line made inert by `plain`, chunk by chunk between
 * runs of spaces, so the line's indentation and column alignment survive: a
 * stack frame keeps its indent and an aligned report keeps its columns. Use
 * it where `plain`'s whitespace collapse would change an ordinary line.
 *
 * Such a line is printed as a line of its own, and a CI log runner reads one
 * that opens with `::` or the legacy `##[` as a workflow command, whatever
 * fence it sits in. So each chunk goes through `logLine`, which splits every
 * `::` pair and `##[` wherever it sits (#2053), after the policy so a deleted
 * character cannot rejoin one. Position never matters; the cost is that a PHP
 * frame's `Foo::bar` reads `Foo: :bar`.
 *
 * @param {unknown} line
 * @param {number} [max] code points kept per chunk
 * @returns {string}
 */
export function plainSpaced(line, max = 4000) {
  return String(line ?? '')
    .split(/( +)/)
    .map((part, i) => (i % 2 ? part : logLine(part, max)))
    .join('');
}
