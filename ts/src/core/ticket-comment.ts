/**
 * ticket-comment -- the run comment `ticket-update` posts (#1964).
 *
 * Every field but the result comes from the `--result` JSON or `CANARY_ENV`,
 * text a test run or an adopter's pipeline writes, so each is neutralised for
 * the surface it lands on:
 *
 *   - GitHub: the body is Markdown. Prose fields are ADR 0051 `md` (escaped,
 *     `#N`, `@user` and URLs defanged), the test file is a fence-safe code
 *     span, and the report URL an autolink only once it parses as http(s).
 *   - Jira: the body is one ADF text node (REST v3, `postJiraComment`), where
 *     wiki markup, mentions and macros never render: a text node can hold no
 *     link, mention or media node. So each value is only made one `plain`
 *     line; escaping it, or wrapping it in `{noformat}`, would print those
 *     characters in the ticket.
 *
 * Split from ticket-updater.ts, which is past the perf size budget.
 */

import { md, plain } from './hardening/index.js';
import { mdCode } from './md-code.js';

// Re-exported so ticket-updater's dry-run lines take `plain` over the edge
// they already have to this module, not a new one (#2000, coupling budget).
export { plain };

export type CommentSurface = 'github' | 'jira';

/** The run facts the comment prints; `RunSummary` satisfies it. */
export interface RunCommentFacts {
  suite_name: string;
  env: string;
  result: string;
  passed: number;
  total: number;
  flaky_count: number;
  duration_s: number;
  test_file: string;
  report_url: string | null;
  passed_names: string[];
  failed_names: [string, string][];
}

/** One value's clamp, in code points: a long test title still fits whole. */
const VALUE_MAX = 1000;

interface Render {
  text(value: unknown): string;
  code(value: string): string;
  url(value: string): string;
}

/** A report URL as a Markdown autolink when it is http(s), else code. */
function mdUrl(value: string): string {
  try {
    const url = new URL(plain(value, VALUE_MAX));
    // `href` is percent-encoded, so it holds no space, `<` or `>` to end the
    // autolink early, and nothing inside `<...>` is read as Markdown.
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return `<${url.href}>`;
    }
  } catch {
    // Not a URL: fall through to a code span.
  }
  return mdCode(value);
}

const RENDER: Record<CommentSurface, Render> = {
  github: {
    text: (v) => md(v, VALUE_MAX),
    code: (v) => (v ? mdCode(String(v)) : ''),
    url: (v) => mdUrl(String(v)),
  },
  jira: {
    text: (v) => plain(v, VALUE_MAX),
    code: (v) => plain(v, VALUE_MAX),
    url: (v) => plain(v, VALUE_MAX),
  },
};

/** Python `str(float)`: an integral duration keeps its trailing `.0`. */
function withTrailingDecimal(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

/** Python: `TicketUpdater._build_comment`, neutralised for `surface`. */
export function renderRunComment(
  summary: RunCommentFacts,
  surface: CommentSurface,
): string {
  const r = RENDER[surface];
  const result = r.text(summary.result);
  const lines: string[] = [
    `\u{1F9EA} Canary Test Run \u2014 ${r.text(summary.suite_name)}`,
    '',
    `Environment: ${r.text(summary.env)}`,
    `Result: ${result} (${r.text(summary.passed)}/${r.text(summary.total)} tests)`,
    `Flaky: ${r.text(summary.flaky_count)}`,
    `Duration: ${r.text(withTrailingDecimal(summary.duration_s))}s`,
    `Run by: canary report --result ${result.toLowerCase()}`,
    '',
    `Test file: ${r.code(summary.test_file)}`,
  ];
  if (summary.report_url) lines.push(`Report: ${r.url(summary.report_url)}`);
  lines.push('', '---');
  if (summary.passed_names?.length) {
    lines.push('Passed:');
    for (const name of summary.passed_names) {
      lines.push(`  \u2713 ${r.text(name)}`);
    }
  }
  if (summary.failed_names?.length) {
    lines.push('Failed:');
    for (const [name, category] of summary.failed_names) {
      lines.push(`  \u2717 ${r.text(name)} \u2014 ${r.text(category)}`);
    }
  }
  return lines.join('\n');
}
