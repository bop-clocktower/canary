/**
 * The mutation report's wording and Markdown escaping (#1568).
 *
 * Split from `mutation-report.ts` to keep it inside the 300-line perf budget.
 * Everything a Stryker report supplies (paths, mutator names, replacements,
 * test names) and every suppression reason is untrusted text on its way into a
 * PR comment, so it is rendered through {@link mdCode}: a code span is the one
 * place GitHub autolinks neither `#N`, `@user` nor a URL (#1673, #1680).
 * A code span makes Markdown inert, not the characters in it, so the text goes
 * through the shared `plain` first (ADR 0051, #1956).
 */

import { md, plain } from '../core/hardening/index.js';
import type { MutationReport } from './mutation.js';
import { UNCLAMPED } from './safe-text.js';

/**
 * Text as an inert Markdown code span. The fence is one backtick longer than
 * the longest run inside it, padded when the text starts or ends with one: a
 * StringLiteral mutant's replacement is often exactly two backticks.
 */
export function mdCode(raw: string): string {
  // One line, no escape or format character: a newline inside a list item
  // could end it (#1568 review), and a bidi control reorders the span (#1956).
  const text = plain(raw, UNCLAMPED);
  if (text === '') return '(empty)';
  const runs = text.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = /^`|`$/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * The warning for sources Stryker left mutated, with each path as `plain`
 * text: a file name is PR content, and the caller's annotation escapes only
 * `%`, CR and LF (#1956).
 */
export function restoredNotice(restored: readonly string[]): string {
  const paths = restored.map((p) => plain(`ts/${p}`, UNCLAMPED)).join(', ');
  return `guardian mutation: Stryker left ${paths} mutated; restored the pre-run contents`;
}

/** A single-backtick code span in guardian's own wording, e.g. `` `foo` ``. */
const CODE_SPAN = /(`[^`\n]+`)/;

/**
 * Guardian prose that may quote PR text, as inert Markdown (#1956): each of
 * its own `` `x` `` spans becomes an {@link mdCode} span, the rest is `md`.
 * A backtick in the quoted text can move a split, but every piece is still
 * neutralised either way. Spaces at a piece's edges are kept as one space,
 * since `md` trims them.
 */
export function mdProse(text: string): string {
  return text
    .split(CODE_SPAN)
    .map((part, i) => {
      if (i % 2 === 1) return mdCode(part.slice(1, -1));
      const lead = /^\s/.test(part) ? ' ' : '';
      const trail = /\S\s+$/.test(part) ? ' ' : '';
      return lead + md(part, UNCLAMPED) + trail;
    })
    .join('');
}

/** Covering tests named per survivor before the rest are only counted. */
const COVERING_SHOWN = 3;

/**
 * A survivor's covering tests as code spans, the first three named and the
 * rest counted. A real run attributes ~20 tests to one guardian survivor, and
 * repeating every name on every survivor buried the report (#486 slice 2); the
 * JSON artifact keeps the full list.
 */
export function coveringTests(names: string[]): string {
  if (names.length === 0) return 'attribution not recorded';
  const shown = names.slice(0, COVERING_SHOWN).map(mdCode).join('; ');
  const rest = names.length - COVERING_SHOWN;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

const TRUNCATED_NOTE =
  '_Truncated to stay under GitHub\u{2019}s comment size limit. The full ' +
  'report is the `mutation-report.json` artifact of this run._';

/**
 * `body` cut at a line boundary so it fits `budget`, with a note naming the
 * artifact that holds the rest. GitHub rejects an oversized body outright, and
 * a rejected sticky is a verdict nobody sees (#369).
 */
export function withinCommentBudget(body: string, budget: number): string {
  if (body.length <= budget) return body;
  const room = budget - TRUNCATED_NOTE.length - 2;
  const cut = body.lastIndexOf('\n', room);
  return `${body.slice(0, cut > 0 ? cut : room)}\n\n${TRUNCATED_NOTE}`;
}

/** The longest abstain reason the report prints, ellipsis included (#1673). */
const REASON_MAX = 200;

/**
 * An abstain reason as inert Markdown. It can carry a report path and a parse
 * error verbatim, so it goes through the shared `md`: escaped, with `#N`,
 * `@user` and URLs defanged (#1956). It is made one plain line first so the
 * 200-character cap counts what prints.
 */
export function mdReason(raw: string): string {
  // Code points, so the cut never splits a surrogate pair.
  const chars = [...plain(raw, UNCLAMPED)];
  if (chars.length <= REASON_MAX) return md(chars.join(''), UNCLAMPED);
  const kept = chars
    .slice(0, REASON_MAX - 1)
    .join('')
    .trimEnd();
  return md(`${kept}\u{2026}`, UNCLAMPED);
}

/**
 * Why a run that killed nothing, and had nothing survive or time out, is an
 * abstention. A suppressed survivor DID run a test, so once survivors were
 * suppressed only the no-coverage mutants may be called uncovered.
 */
export function noKillReason(report: Omit<MutationReport, 'verdict'>): string {
  const suppressed = report.suppressed.length;
  if (suppressed === 0) {
    return 'no mutant was covered by any test, so nothing could be killed';
  }
  const gaps =
    report.noCoverage > 0
      ? ` and ${report.noCoverage} had no covering test`
      : '';
  return (
    `no mutant was killed: ${suppressed} survivor(s) were suppressed with ` +
    `canary:allow-mutant${gaps}, so the run verified nothing`
  );
}

/** The disclosure line every report carries, abstentions included. */
export function excludedLine(report: MutationReport): string {
  if (report.excludedTests.length === 0) {
    return 'No test files were excluded from the mutation run.';
  }
  return (
    `${report.excludedTests.length} test file(s) excluded from the mutation ` +
    `run (they cannot run in Stryker's worker-thread pool), so a mutant only ` +
    `these would kill reads as survived: ${report.excludedTests.map(mdCode).join(', ')}`
  );
}
