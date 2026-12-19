// Ingest reporter: what a suite says about its tests in plain words (#1151).
// A test's `description` annotation, as the note the dashboard gets and the
// text `canary.run/1` carries. A leaf: ingest.ts and run-record.ts call it.
import { redactText } from '../redact.js';
import type { ResultEntry } from '../types.js';

const DESCRIPTION = 'description';

/** The reporter's own cap; the run contract sets none. */
const MAX_DESCRIPTION = 500;

/**
 * One line, redacted, then cut, in that order, so a credential across the cut
 * never leaves a fragment (#1354). A cut through a surrogate pair drops the
 * half it would leave.
 */
function descriptionText(text: string): string {
  return redactText(text.replace(/\s+/g, ' ').trim())
    .slice(0, MAX_DESCRIPTION)
    .replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * A test's first non-blank `description` annotation as its `annotations`, or
 * nothing to spread. A plain-JS suite can put any value there, and a throw
 * here would cost the whole result, so anything but text is skipped.
 */
export function descriptionNote(
  annotations: ReadonlyArray<{ type: string; description?: unknown }> = [],
): Pick<ResultEntry, 'annotations'> {
  for (const { type, description } of annotations) {
    if (type !== DESCRIPTION || typeof description !== 'string') continue;
    const text = descriptionText(description);
    if (text) return { annotations: [{ type: DESCRIPTION, description: text }] };
  }
  return {};
}

/** The note's text on a row; a `counts` note (#1864) is not a description. */
function descriptionOf(row: ResultEntry): string | undefined {
  return row.annotations?.find((a) => a.type === DESCRIPTION)?.description;
}

/**
 * A row's `features` and `description` for `canary.run/1`, each absent when
 * the suite said nothing. The contract refuses a blank slug, which would lose
 * the whole file, so blanks are dropped; a row left with none said nothing,
 * which is not the `[]` that says "covers no feature".
 */
export function coverageOf(row: ResultEntry): {
  features?: string[];
  description?: string;
} {
  const slugs = row.features?.filter((f) => f.trim());
  const answered = slugs && (slugs.length > 0 || row.features?.length === 0);
  const description = descriptionOf(row);
  return {
    ...(answered ? { features: slugs } : {}),
    ...(description ? { description } : {}),
  };
}
