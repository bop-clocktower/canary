// Ingest reporter: what a suite says about its tests (#1151): a test's
// `description` annotation, and the one line a run logs about what it does and
// does not report.
import { redactText } from '../redact.js';
import { errText } from '../transport.js';
import { coverageOf } from '../run-record.js';
import type { IngestPayload, ResultEntry } from '../payload.js';

const DESCRIPTION = 'description';

/** The reporter's own cap; the run contract sets none. */
const MAX_DESCRIPTION = 500;

/**
 * Redacted, made one line, redacted again, then cut. A named secret is matched
 * literally, so one holding a newline or two spaces must be found before the
 * text is collapsed, and one wrapped across lines only after. The cut is last,
 * so a credential across it never leaves a fragment (#1354); a cut through a
 * surrogate pair drops the half it would leave.
 */
function descriptionText(text: string): string {
  return redactText(redactText(text).replace(/\s+/g, ' ').trim())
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
    if (text)
      return { annotations: [{ type: DESCRIPTION, description: text }] };
  }
  return {};
}

/**
 * `reporting: level e2e · features 310/412 · descriptions 0/412 · full test
 * list yes`: the reporting standard's per-run items, counted from the request
 * itself, so a project sees its gaps in CI with no site and no setup.
 */
function reportingLine(payload: IngestPayload): string {
  const { results, level, collected } = payload;
  const of = (says: (r: ResultEntry) => boolean) =>
    `${results.filter(says).length}/${results.length}`;
  return [
    `reporting: level ${String(level ?? '').trim() || 'not set'}`,
    `features ${of((r) => coverageOf(r).features !== undefined)}`,
    `descriptions ${of((r) => coverageOf(r).description !== undefined)}`,
    `full test list ${collected ? 'yes' : 'no'}`,
  ].join(' · ');
}

/** Writes the line. It is information: failing to build it never costs the push. */
export function writeReporting(
  payload: IngestPayload,
  write: (line: string) => void,
): void {
  let line: string;
  try {
    line = reportingLine(payload);
  } catch (err) {
    line = `reporting line unavailable — ${errText(err)}`;
  }
  write(line);
}
