/**
 * md-code -- untrusted text as inert Markdown code (#1956, #1964, #2015).
 *
 * A code span is the one place GitHub autolinks neither `#N`, `@user` nor a
 * URL, so it is how a path or an endpoint reaches a comment readable. It makes
 * Markdown inert, not the characters in it, so the text is the ADR 0051
 * `plain` first. Lives in core so engine code (ticket-update) can use it;
 * guardian re-exports it from `mutation-text.ts`, where it began, and the
 * analysis reports take it here too (#2015 folded their `codeSpan` copy in).
 */

import { md, plain, visible } from './hardening/index.js';

// The prose half of the policy, so a renderer takes both from one module.
export { md };

/** A backtick fence one longer than the longest run in `text`. */
const fenceFor = (text: string, min: number): string => {
  const runs = text.match(/`+/g) ?? [];
  return '`'.repeat(Math.max(min - 1, ...runs.map((r) => r.length)) + 1);
};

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
  const fence = fenceFor(text, 1);
  const pad = /^`|`$/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * The migrator's `MarkdownView` (#2015): repository text as a code span or
 * as inert prose. Unclamped prose, like `mdCode`: a report is read whole.
 */
export const MARKDOWN_VIEW = {
  code: (value: string): string => mdCode(value),
  prose: (value: string): string => md(value, Number.POSITIVE_INFINITY),
};

/**
 * Lines as one fenced code block (#2015): each line shows its hidden bytes
 * (`visible`), and the fence is longer than any backtick run inside, so no
 * line can close the block early and continue as live Markdown.
 */
export function mdFence(lines: readonly string[], info = 'text'): string[] {
  const shown = lines.map((l) => visible(l, { quote: false }));
  const fence = fenceFor(shown.join('\n'), 3);
  return [`${fence}${info}`, ...shown, fence];
}
