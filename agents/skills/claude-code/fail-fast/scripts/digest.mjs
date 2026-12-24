// digest -- loud, categorized failure digest (pure). Ported behavior-for-
// behavior from the Python original.
//
// Turns a list of failures into a terse CI-log digest + `::error` workflow
// annotations + a non-zero exit code, so an engineer triages from the run log
// without opening the HTML report.

import { FAILURE_CATEGORIES, categorizeFailure } from './failures.mjs';
import { plain } from '../../../lib/hardening/output.mjs';
import { annotation } from '../../../lib/hardening/workflow-command.mjs';
import { ABSTAINED_LINE, nothingRan } from '../../../lib/playwright-status.mjs';

// Output glyphs kept as \u escapes so the source stays ASCII while the emitted
// text is byte-identical to the Python original.
const CHECK = '\u2705'; // white heavy check mark
const CROSS = '\u274c'; // cross mark
const DASH = '\u2014'; // em dash

// A title is a whole `suite > spec > test` path, so it keeps the annotation
// budget rather than the skills' 200-code-point default (#1965).
const TITLE_MAX = 4000;

/** Exit code reserved family-wide for "abstained" (ADR 0009, #508 D4). */
const EXIT_ABSTAINED = 3;

/**
 * @typedef {{text: string, annotations: string[], exitCode: number}} Digest
 * @typedef {{total: number, executed: number, unknown?: number}} Counts
 */

/** The pass line, naming any test left out of it for its unknown status. */
function passText(unknown) {
  const pass = `${CHECK} 0 failing tests.`;
  if (unknown === 0) return pass;
  const tests = `${unknown} test${unknown === 1 ? '' : 's'}`;
  return `${pass} ${tests} of unknown status not counted.`;
}

function firstLine(error, limit = 160) {
  if (!error) return '(no error message)';
  for (const raw of error.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line) return plain(line.slice(0, limit));
  }
  return '(no error message)';
}

/**
 * Build the digest text, `::error` annotations, and exit code from failures.
 * `counts` is the run's denominator; without it only the failures are known
 * to have run, so an empty list with no counts abstains rather than passes.
 *
 * @param {Array<{title: string, file: (string|null), line: (number|null),
 *                error: (string|null)}>} failures
 * @param {Counts} [counts]
 * @returns {Digest}
 */
export function buildDigest(failures, counts) {
  const {
    total = failures.length,
    executed = failures.length,
    unknown = 0,
  } = counts ?? {};
  if (!failures.length && executed === 0) {
    return {
      text: `ABSTAINED: ${nothingRan({ total, unknown })}.\n${ABSTAINED_LINE}`,
      annotations: [],
      exitCode: EXIT_ABSTAINED,
    };
  }
  if (!failures.length) {
    return { text: passText(unknown), annotations: [], exitCode: 0 };
  }

  return {
    text: triageText(failures),
    annotations: failures.map(annotationFor),
    exitCode: 1,
  };
}

/** The failures grouped by category, in FAILURE_CATEGORIES order. */
function triageText(failures) {
  const n = failures.length;
  const byCat = new Map();
  for (const f of failures) {
    const cat = categorizeFailure(f.error);
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(f);
  }

  const lines = [
    `${CROSS} ${n} failing test${n !== 1 ? 's' : ''} ${DASH} triage by category:`,
    '',
  ];
  for (const cat of FAILURE_CATEGORIES) {
    const bucket = byCat.get(cat);
    if (!bucket || !bucket.length) continue;
    lines.push(`  ${cat} (${bucket.length}):`);
    for (const f of bucket) {
      lines.push(
        `    - ${plain(f.title, TITLE_MAX)} ${DASH} ${firstLine(f.error)}`,
      );
    }
  }
  return lines.join('\n');
}

/**
 * One GitHub `::error` annotation, with file and line when known. Built by the
 * shared `annotation`, so a newline in a title or file cannot start a second,
 * forged command (#1965).
 */
function annotationFor(f) {
  const cat = categorizeFailure(f.error);
  const props = { file: f.file, line: f.line, title: 'Test failure' };
  return annotation(
    'error',
    props,
    `${f.title} ${DASH} ${cat}: ${firstLine(f.error)}`,
  );
}
