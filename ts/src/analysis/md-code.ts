/**
 * An inert Markdown code span for repository text (#2000): `plain` (one line,
 * no escape or hidden character), then a fence longer than any backtick run
 * inside, so the text can neither close the span nor start a line. Shared by
 * the analyze reports and the manhunter dossier, whose layer cannot reach
 * guardian's `mdCode`.
 */

import { plain } from '../core/hardening/index.js';

// The prose half of the policy, so a report takes both from one module.
export { md } from '../core/hardening/index.js';

export function codeSpan(raw: string): string {
  const body = plain(raw);
  const runs = body.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = body.startsWith('`') || body.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${body}${pad}${fence}`;
}
