// render -- Markdown renderer for Playwright test results (self-contained,
// pure). Ported behavior-for-behavior from the Python original.
//
// Output glyphs are kept as \u escapes so the source stays ASCII while the
// emitted Markdown bytes are byte-identical to the Python original:
//   MIDDOT   U+00B7 MIDDLE DOT         -- status-line separator
//   ELLIPSIS U+2026 HORIZONTAL ELLIPSIS -- error-truncation marker
//   EMDASH   U+2014 EM DASH            -- flaky/unknown-line separator
// Since #1965 a title, location and error line are neutralised first (see
// formatLocation), so a title holding Markdown punctuation no longer matches.
import { codeSpan, md, plainSpaced } from '../../../lib/hardening/output.mjs';
import { fence } from '../../../lib/hardening/workflow-command.mjs';
import { ABSTAINED_LINE } from '../../../lib/playwright-status.mjs';
import { abstentionReason } from './parse.mjs';

const MIDDOT = '\u00b7';
const ELLIPSIS = '\u2026';
const EMDASH = '\u2014';

const ERROR_LINE_LIMIT = 10;

/** A title is a whole describe path; keep it whole as the old report did. */
const TITLE_MAX = 4000;

// Reproduce Python str.splitlines(): it splits on \n, \r, \r\n, \v, \f, and the
// \x1c-\x1e / \x85 / \u2028 / \u2029 boundaries, and yields NO trailing empty
// element for a trailing boundary. A naive "a\n".split("\n") would add a
// spurious blank line inside the fenced error block, so match splitlines.
function splitlines(s) {
  const re = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/g;
  const parts = [];
  let last = 0;
  let m;
  while ((m = re.exec(s)) !== null) {
    parts.push(s.slice(last, m.index));
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push(s.slice(last));
  return parts;
}

// Match Python's f"{ms/1000:.1f}" byte-for-byte, including round-half-to-EVEN
// on exact ties. JS `(ms/1000).toFixed(1)` rounds half-UP, so it diverges
// wherever ms/1000 lands on an exactly-representable .5-tenths tie -- which for
// integer milliseconds is precisely ms == 250 (mod 500) (x.25 / x.75, the only
// dyadic half-tenths): 250ms -> Python "0.2s" vs toFixed "0.3s". At those ties
// the two candidate tenths are floor(ms/100) and +1; Python picks the even one.
// Non-tie values are not exact halves, so toFixed already rounds them to the
// same nearest tenth Python does. Assumes the integer-ms contract (a fractional
// duration is rounded by toFixed, matching Python for all non-tie inputs).
function formatDurationSeconds(ms) {
  if (ms % 500 === 250) {
    const lowerTenths = Math.floor(ms / 100);
    const tenths = lowerTenths % 2 === 0 ? lowerTenths : lowerTenths + 1;
    return (tenths / 10).toFixed(1);
  }
  return (ms / 1000).toFixed(1);
}

// Titles, files and error text are the suite's, so a pull request's (#1965):
// a title becomes a heading through `md` (no forged heading, link or
// mention), the location is a fence-safe code span, and the error sits in a
// fence longer than any backtick run inside it, each line made inert by
// `plainSpaced` so a stack frame keeps its indentation.
function formatLocation(r) {
  if (!r.file) return '';
  return codeSpan(r.line ? `${r.file}:${r.line}` : r.file, TITLE_MAX);
}

function errorBlock(error) {
  let lines = splitlines(error).map((l) => plainSpaced(l));
  if (lines.length > ERROR_LINE_LIMIT) {
    lines = lines
      .slice(0, ERROR_LINE_LIMIT)
      .concat([`${ELLIPSIS} (truncated)`]);
  }
  return `\n${fence(lines).join('\n')}\n`;
}

function failedSection(results) {
  const failed = results.filter((r) => r.status === 'failed');
  if (!failed.length) return [];
  const parts = [`\n## Failed (${failed.length})\n`];
  for (const r of failed) {
    parts.push(`\n### ${md(r.title, TITLE_MAX)}\n`);
    const loc = formatLocation(r);
    if (loc) parts.push(`\n${loc}\n`);
    if (r.error) parts.push(errorBlock(r.error));
  }
  return parts;
}

/** One line per test of `status`, under its own heading; [] when none. */
function listSection(results, status, heading) {
  const listed = results.filter((r) => r.status === status);
  if (!listed.length) return [];
  return [
    `\n## ${heading} (${listed.length})\n`,
    ...listed.map((r) => {
      const loc = formatLocation(r);
      return `\n- ${loc ? loc + ` ${EMDASH} ` : ''}${md(r.title, TITLE_MAX)}\n`;
    }),
  ];
}

/** The abstention, in the report itself: a reader may see nothing else. */
function abstentionBanner(data) {
  const reason = abstentionReason(data);
  return reason === null ? [] : [`\n> **${ABSTAINED_LINE}** ${reason}.\n`];
}

/** `**2 failed** <MIDDOT> **1 flaky** ...`: one chip per non-zero status. */
function statusChips(data) {
  return ['failed', 'flaky', 'passed', 'skipped', 'unknown']
    .filter((status) => data[status])
    .map((status) => `**${data[status]} ${status}**`);
}

/** Render a ReportData to the themed Markdown report. */
export function renderMarkdown(data) {
  const parts = ['# Test Report\n\n'];

  // Status line, e.g.:
  //   **2 failed** <MIDDOT> **1 flaky** <MIDDOT> **14 passed** <MIDDOT>
  //   **1 skipped** <MIDDOT> 18 tests <MIDDOT> 12.4s
  const chips = statusChips(data);
  const durationS = formatDurationSeconds(data.duration_ms);
  let statusLine = `${data.total} tests ${MIDDOT} ${durationS}s\n`;
  if (chips.length) {
    statusLine = chips.join(` ${MIDDOT} `) + ` ${MIDDOT} ` + statusLine;
  }
  parts.push(statusLine);
  parts.push(
    ...abstentionBanner(data),
    ...failedSection(data.results),
    ...listSection(data.results, 'flaky', 'Flaky'),
    ...listSection(data.results, 'unknown', 'Unknown status'),
  );

  // Summary table
  parts.push('\n## Summary\n');
  parts.push('\n| Status | Count |\n| --- | --- |\n');
  parts.push(`| Passed | ${data.passed} |\n`);
  parts.push(`| Failed | ${data.failed} |\n`);
  parts.push(`| Flaky | ${data.flaky} |\n`);
  parts.push(`| Skipped | ${data.skipped} |\n`);
  if (data.unknown) parts.push(`| Unknown | ${data.unknown} |\n`);
  parts.push(`| **Total** | **${data.total}** |\n`);

  return parts.join('');
}
