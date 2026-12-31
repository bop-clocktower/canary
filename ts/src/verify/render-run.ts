/** The two forms of a `canary verify` report: text for people, and JSON. */
import { text } from '../core/hardening/human.js';
import type { Plan, PlannedJourney } from './plan.js';
import type { TestRow } from './report.js';
import type { CommandRun, Judged } from './run.js';
import { changedLines, names, NOT_NEEDED, REASON } from './render.js';
import type { JourneyResult, OtherFile, PassKind, Verdict } from './verdict.js';

/** Tests named before the rest become a count. */
const SHOWN = 10;

const some = <T>(all: readonly T[], show: (one: T) => string): string[] => [
  ...all.slice(0, SHOWN).map(show),
  ...(all.length > SHOWN ? [`and ${all.length - SHOWN} more`] : []),
];
const count = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? '' : 's'}`;

const HOW: Record<PassKind, string> = {
  live: 'live',
  'fake-backend': 'with a fake backend',
  mocked: 'mocked',
  disputed: 'in a file that has a mock',
  unlabelled: 'with no "ran against" label',
};

function passes(passed: JourneyResult['passed']): string[] {
  const kinds = (Object.keys(HOW) as PassKind[]).filter((k) => passed[k] > 0);
  const [only] = kinds;
  if (kinds.length === 1 && only !== undefined && only !== 'live') {
    const n = passed[only];
    return [`${n} passed, ${n === 1 ? '' : 'all '}${HOW[only]}`];
  }
  return kinds.map((k) => `${passed[k]} passed ${HOW[k]}`);
}

function summary(j: JourneyResult): string {
  if (j.planned.tests.length === 0) return 'no API or end-to-end test';
  const skipped = some(j.skipped, (t) => `"${text(t.name)}"`).join(', ');
  const parts = [
    ...(j.failed.length > 0 ? [`${j.failed.length} failed`] : []),
    ...passes(j.passed),
    ...(j.retried > 0 ? [`${j.retried} only on a retry`] : []),
    ...(j.skipped.length > 0
      ? [`${j.skipped.length} skipped: ${skipped}`]
      : []),
  ];
  return parts.join(', ') || 'no test result';
}

const failure = ({ name, error }: TestRow): string[] => [
  `  ${text(name)}`,
  ...(error ?? '').split('\n').map((line) => `    ${text(line)}`),
];

const details = (j: JourneyResult): string[] => [
  ...j.failed.slice(0, SHOWN).flatMap(failure),
  ...(j.failed.length > SHOWN ? [`  and ${j.failed.length - SHOWN} more`] : []),
  ...some(j.noResult, (file) => `  no result for ${text(file)}`),
];

const GROUPS: [string, Verdict][] = [
  ['FAILED', 'failed'],
  ['NOT PROVED', 'not-proved'],
  ['PROVED', 'proved'],
];
const TITLE_WIDTH = 'NOT PROVED  '.length;

function group(
  [title, verdict]: (typeof GROUPS)[number],
  all: readonly JourneyResult[],
): string[] {
  const width = Math.max(...all.map((j) => text(j.planned.journey.id).length));
  const lines = all
    .filter((j) => j.verdict === verdict)
    .flatMap((j) => [
      `${text(j.planned.journey.id).padEnd(width)}  ${summary(j)}`,
      ...details(j),
    ]);
  return (lines.length > 0 ? lines : ['none']).map((line, i) =>
    `${(i === 0 ? title : '').padEnd(TITLE_WIDTH)}${line}`.trimEnd(),
  );
}

const section = (title: string, lines: readonly string[]): string[] =>
  lines.length === 0 ? [] : ['', title, ...lines.map((l) => `  ${l}`)];

function commandLines(run: CommandRun, minutes: number): string[] {
  const { exitCode, timedOut, problem } = run;
  const ending =
    exitCode === null ? 'was ended by a signal' : `gave exit code ${exitCode}`;
  return [
    ...(timedOut
      ? [`It was stopped at the time limit (${count(minutes, 'minute')}).`]
      : exitCode === 0
        ? []
        : [`It ${ending}, so this run doesn't pass.`]),
    ...(problem === null ? [] : [`${text(problem)}, so it proves nothing.`]),
    ...(run.passedWithoutFile > 0
      ? [
          `${count(run.passedWithoutFile, 'passed test')} in the report named no file in this repo, so they prove nothing.`,
        ]
      : []),
    ...(run.failedWithoutFile.length > 0
      ? ['It failed outside any test file:']
      : []),
    ...run.failedWithoutFile.slice(0, SHOWN).flatMap(failure),
  ];
}

const labelLines = ({ labels }: Judged): string[] => [
  ...labels.disputes.map(
    (d) =>
      `${text(d.file)}:${d.line} has a mock (${text(d.pattern)}), so "live" doesn't count there`,
  ),
  ...labels.unreadable.map(
    (f) => `${text(f)} can't be read, so "live" doesn't count there`,
  ),
  ...labels.invalid.map((f) => `${text(f)} has a label canary doesn't know`),
  ...labels.unchecked.map(
    (f) => `${text(f)} counts as live, but canary can't look for mocks in it`,
  ),
];

function reasons(needed: readonly PlannedJourney[], ran: boolean): string[] {
  const verb = ran ? 'Ran' : 'Needed';
  const why = needed.map((j) => REASON[j.why](j.files));
  if (new Set(why).size === 1 && needed.length > 1) {
    return [`${verb} all ${needed.length}: ${why[0]}`];
  }
  return needed.map((j, i) => `${verb} ${text(j.journey.id)}: ${why[i]}`);
}

function leftOut(plan: Plan): string[] {
  const out = plan.journeys.filter((j) => !j.needed);
  if (out.length === 0) return [];
  return [`Left out: ${out.map((j) => text(j.journey.id)).join(', ')}`];
}

export const renderNotNeeded = (plan: Plan): string =>
  [NOT_NEEDED, '', ...leftOut(plan), ...changedLines(plan.changedFields)].join(
    '\n',
  );

function headline({ journeys, proved }: Judged): string {
  const { length: all } = journeys;
  const done = journeys.filter((j) => j.verdict === 'proved').length;
  const but = done === all && !proved ? ', but the run did not pass' : '';
  return `${done} of ${all} critical journey${all === 1 ? '' : 's'} proved${but}`;
}

const otherLine = ({ file, tests, failed }: OtherFile): string =>
  `${text(file)} (${count(tests, 'test')}${failed > 0 ? `, ${failed} failed` : ''})`;

export function renderRun(plan: Plan, judged: Judged): string {
  const { journeys, run } = judged;
  return [
    headline(judged),
    '',
    ...GROUPS.flatMap((g) => group(g, journeys)),
    ...section(
      'THE COMMAND',
      run === null ? [] : commandLines(run, plan.settings.minutes),
    ),
    ...section('THE END OF ITS OUTPUT', (run?.output ?? []).map(text)),
    ...section('LABELS', labelLines(judged)),
    ...section(
      'ALSO RAN, AND PROVES NOTHING',
      some(run?.otherFiles ?? [], otherLine),
    ),
    '',
    ...reasons(
      journeys.map((j) => j.planned),
      run !== null,
    ),
    ...leftOut(plan),
    ...changedLines(plan.changedFields),
  ].join('\n');
}

const failedJson = ({ name, file, error }: TestRow) => ({
  name,
  file,
  ...(error === undefined ? {} : { error }),
});

export const notNeededJson = (plan: Plan): Record<string, unknown> =>
  envelope('not-needed', plan, { journeys: [] });

export function runJson(plan: Plan, judged: Judged): Record<string, unknown> {
  const { proved, journeys, run, labels } = judged;
  return envelope(proved ? 'proved' : 'not-proved', plan, {
    journeys: journeys.map(({ planned, ...j }) => ({
      id: planned.journey.id,
      name: planned.journey.name,
      why: planned.why,
      files: planned.files,
      tests: planned.tests,
      ...j,
      failed: j.failed.map(failedJson),
      skipped: j.skipped.map((t) => t.name),
    })),
    run:
      run === null
        ? null
        : { ...run, failedWithoutFile: run.failedWithoutFile.map(failedJson) },
    labels,
  });
}

const envelope = (
  status: string,
  plan: Plan,
  body: Record<string, unknown>,
): Record<string, unknown> => ({
  status,
  base: plan.base,
  ...body,
  leftOut: plan.journeys
    .filter((j) => !j.needed)
    .map(({ journey, why, files }) => ({
      id: journey.id,
      name: journey.name,
      why,
      files,
    })),
  settings: plan.settings,
  changedFields: plan.changedFields,
});
