/**
 * md-code -- untrusted text as an inert Markdown code span (#1956, #1964).
 *
 * A code span is the one place GitHub autolinks neither `#N`, `@user` nor a
 * URL, so it is how a path or an endpoint reaches a comment readable. It makes
 * Markdown inert, not the characters in it, so the text is the ADR 0051
 * `plain` first. Lives in core so engine code (ticket-update) can use it;
 * guardian re-exports it from `mutation-text.ts`, where it began.
 */

import { plain } from './hardening/index.js';

/**
 * Text as an inert Markdown code span. The fence is one backtick longer than
 * the longest run inside it, padded when the text starts or ends with one: a
 * StringLiteral mutant's replacement is often exactly two backticks.
 */
export function mdCode(raw: string): string {
  // One line, no escape or format character: a newline inside a list item
  // could end it (#1568 review), and a bidi control reorders the span (#1956).
  // Unclamped: the comment's own budget bounds it, not a per-value cap.
  const text = plain(raw, Number.POSITIVE_INFINITY);
  if (text === '') return '(empty)';
  const runs = text.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = /^`|`$/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}
