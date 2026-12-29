/** What the results ran against, under the headline (ADR 0057). */
import { md } from '../../core/md-code.js';
import { RAN_AGAINST } from '../../core/ran-against.js';
import { LABELS } from '../grading/types.js';
import type { GradedMap } from '../grading/types.js';

const UNSAID = `No result says what it ran against. Label a run with \`canary history record --ran-against <${RAN_AGAINST.join('|')}>\`, or set the Playwright reporter's \`ranAgainst\` option.`;

const fileLine = (what: string, files: readonly string[]): string[] =>
  files.length === 0
    ? []
    : ['', `${what} (${files.length}): ${files.map((f) => md(f)).join(', ')}`];

export function ranAgainstLines(m: GradedMap): string[] {
  const { headline: h, grading } = m;
  const r = grading.ranAgainst;
  if (h.abstained) return [];
  if (h.passedLive === null) return ['', UNSAID];
  const counts = LABELS.filter((l) => r.inWindow[l] > 0)
    .map((l) => `${r.inWindow[l]} ${l}`)
    .join(', ');
  return [
    '',
    `**${h.passedLive} of ${h.journeys} journeys passed live**`,
    '',
    `Results in the window, on the journeys' test files: ${counts === '' ? 'none' : counts}`,
    ...(r.disputes.length === 0
      ? []
      : ['', `Disputed, in any test file (${r.disputes.length}):`, '']),
    ...r.disputes.map(
      (d) =>
        `- ${md(d.file)}:${d.line} labelled live, but uses ${md(d.pattern)}`,
    ),
    ...fileLine(
      'Labelled live, but the test file could not be read, so unknown',
      r.unreadable,
    ),
    ...fileLine(
      'Labelled live, but not checked for mocks (no patterns for this language)',
      r.unchecked,
    ),
    ...fileLine(
      `Label not one of ${RAN_AGAINST.join(', ')}, so unknown`,
      r.invalid,
    ),
  ];
}
