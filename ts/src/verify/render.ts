/** The two forms of a `canary verify --list` report: text for people, and JSON. */

import { text } from '../core/hardening/human.js';
import type { ChangedField, Used } from './combine.js';
import type { Why } from './choose.js';
import type { Plan, PlannedJourney } from './plan.js';

/** Files named before the rest become a count. */
const SHOWN = 3;

export function names(files: readonly string[]): string {
  const more = files.length - SHOWN;
  const list = files.slice(0, SHOWN).map((f) => text(f));
  return list.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

export const REASON: Record<Why, (files: readonly string[]) => string> = {
  'no-base': () => 'no --base was given, so every critical journey is needed',
  setup: (files) => `test setup or config changed: ${names(files)}`,
  unclaimed: (files) =>
    `${names(files)} belong${files.length === 1 ? 's' : ''} to no journey`,
  changed: (files) => `changed: ${names(files)}`,
  'no-paths': () => 'it has no "paths", so every change needs it',
  'not-affected': () => 'nothing it covers changed',
};

const USED: Record<Used, string> = {
  base: "the base's version is used",
  pr: "this PR's version is used",
  both: "the base's are used, plus any this PR adds",
  weaker: 'the weaker of the two is used',
};

export const NOT_NEEDED =
  'Not needed for this change: it touches no critical journey.';

function headline(journeys: readonly PlannedJourney[]): string {
  const needed = journeys.filter((j) => j.needed).length;
  if (needed === 0) return NOT_NEEDED;
  const noun = journeys.length === 1 ? 'journey' : 'journeys';
  return `${needed} of ${journeys.length} critical ${noun} would run.`;
}

function journeyLines(j: PlannedJourney): string[] {
  const why = `    Why: ${REASON[j.why](j.files)}`;
  if (!j.needed) return [`  ${text(j.journey.id)}`, why];
  const tests =
    j.tests.length === 0
      ? ['    Tests: it has no test to run (no API or end-to-end test)']
      : ['    Tests:', ...j.tests.map((t) => `      ${text(t)}`)];
  return [`  ${text(j.journey.id)}`, why, ...tests];
}

const section = (title: string, journeys: PlannedJourney[]): string[] =>
  journeys.length === 0 ? [] : ['', title, ...journeys.flatMap(journeyLines)];

const changedLine = ({ field, journey, used }: ChangedField): string =>
  `  ${journey === undefined ? '' : `${text(journey)}: `}${field} (${USED[used]})`;

/** What the PR changes in its own bar, or nothing. */
export const changedLines = (fields: readonly ChangedField[]): string[] =>
  fields.length === 0
    ? []
    : ['', 'THIS PR CHANGES', ...fields.map(changedLine)];

export function renderPlan({ journeys, changedFields }: Plan): string {
  return [
    headline(journeys),
    ...section(
      'WOULD RUN',
      journeys.filter((j) => j.needed),
    ),
    ...section(
      'NOT NEEDED',
      journeys.filter((j) => !j.needed),
    ),
    ...changedLines(changedFields),
    '',
    'Nothing was run.',
  ].join('\n');
}

export const planJson = (plan: Plan): Record<string, unknown> => ({
  status: plan.journeys.some((j) => j.needed) ? 'would-run' : 'not-needed',
  base: plan.base,
  journeys: plan.journeys.map(({ journey, needed, why, files, tests }) => ({
    id: journey.id,
    name: journey.name,
    needed,
    why,
    files,
    tests,
  })),
  settings: plan.settings,
  changedFields: plan.changedFields,
});
