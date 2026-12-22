// hardening/output -- what a skill's printers import (#1965).
//
// `plain` and `md` are text.mjs's, re-exported unchanged (ADR 0051); this
// file adds `codeSpan`. A renderer imports them from here, in one edge,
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

import { MAX_TEXT, md, plain } from './text.mjs';

export { md, plain };
// errors.mjs's two reasons, for a printer whose module has no edge to spare.
export { systemErrorReason } from './errors.mjs';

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
