/**
 * Guardian's glue to the shared hardening module (ADR 0051, #1956).
 *
 * Every guardian surface that prints PR-controlled text (diff paths, test
 * titles, config values, mutant source) routes it through
 * `../core/hardening`: `plain` for terminal lines and annotations, `md` for
 * the sticky comment and the step summary, a fence-safe code span
 * (`mutation-text.ts#mdCode`) for paths. This file holds only what guardian
 * adds on top: the no-clamp bound and the content-free config warning.
 */

import { plain } from '../core/hardening/index.js';

/**
 * No clamp, for text another budget already bounds (the comment's row budget,
 * the 65 536-character cap). The shared default of 200 code points would cut
 * a long path or a list of uncovered lines mid-value.
 */
export const UNCLAMPED = Number.POSITIVE_INFINITY;

/** A config warning stays one bounded line: values are clamped one by one. */
const WARNING_MAX = 2000;

/** The JSON.parse message, which on Node 22 quotes the file bytes it hit. */
const JSON_FAILURE = /is not valid JSON: [\s\S]*$/;

/** Only a number is taken from the parser's message, never its text. */
const POSITION = /position (\d+)/;

/**
 * A config warning safe for stderr: the JSON.parse message replaced by a
 * content-free reason (as `agents/skills/lib/hardening/errors.mjs`'s
 * `jsonErrorReason`), then `plain`. A malformed `harness.config.json` is PR
 * content, so its bytes must not reach the job log as escape sequences.
 */
export function configWarning(warning: string): string {
  const safe = warning.replace(JSON_FAILURE, (failure) => {
    const at = POSITION.exec(failure);
    const where = at ? `at position ${at[1]}` : '(no position given)';
    return `is not valid JSON: SyntaxError ${where}`;
  });
  return plain(safe, WARNING_MAX);
}
