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

import { plain, splitLineCommands } from '../core/hardening/index.js';

/**
 * No clamp, for text another budget already bounds (the comment's row budget,
 * the 65 536-character cap). The shared default of 200 code points would cut
 * a long path or a list of uncovered lines mid-value.
 */
export const UNCLAMPED = Number.POSITIVE_INFINITY;

/** A config warning stays one bounded line: values are clamped one by one. */
const WARNING_MAX = 2000;

/**
 * A config warning safe for stderr, as one bounded `plain` line. A malformed
 * `harness.config.json` is PR content, but its parse warning is already
 * content-free at the source: `readJsonWithWarning` words it with the shared
 * `jsonErrorReason` (#2004), so guardian no longer rewrites it here. The
 * coercion warnings joined into the same slot quote config values, which
 * `plain` neutralises.
 */
export function configWarning(warning: string): string {
  return splitLineCommands(plain(warning, WARNING_MAX));
}
