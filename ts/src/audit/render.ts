/**
 * The audit for a person. It reports time and repeats as evidence: it never
 * says a test should go, because some repeats are there on purpose.
 */
import { text } from '../core/hardening/human.js';
import type { Change } from './compare.js';
import type { RepeatedTest, RepeatGroup } from './repeats.js';
import type { Audit, Comparison } from './report.js';
import type { JobTime } from './times.js';

/** How many groups, and tests in each, the text spells out. */
const GROUPS = 10;
const TESTS = 5;

function duration(ms: number | null): string {
  if (ms === null) return 'not measured';
  const s = ms / 1000;
  if (s < 59.95) return `${s.toFixed(1)}s`;
  const whole = Math.round(s);
  if (whole < 3600) return `${Math.floor(whole / 60)}m ${whole % 60}s`;
  const minutes = Math.round(s / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const count = (n: number, one: string): string =>
  `${n} ${one}${n === 1 ? '' : 's'}`;

/** Rows as columns, each as wide as its widest cell. */
function columns(rows: readonly string[][]): string[] {
  const widths = rows[0]!.map((_, i) =>
    Math.max(...rows.map((r) => r[i]!.length)),
  );
  return rows.map((r) =>
    r
      .map((cell, i) => cell.padEnd(widths[i]!))
      .join('  ')
      .trimEnd(),
  );
}

function jobRow(j: JobTime): string[] {
  const untimed = j.machineMs === null;
  return [
    text(j.job),
    untimed ? 'untimed' : duration(j.waitMs),
    untimed ? 'untimed' : duration(j.machineMs),
    j.testMs === null ? 'no results' : duration(j.testMs),
  ];
}

function timeSection(a: Audit): string[] {
  const { waitMs, machineMs, testMs } = a.time;
  const total = [
    ['Wait time', duration(waitMs), 'first job asked for to last job done'],
    ['Machine time', duration(machineMs), "every job's time added up"],
    ['Test time', duration(testMs), "every test's time added up"],
  ];
  const which = a.ciRuns > 1 ? ' (the usual CI run)' : '';
  const jobs = [['Job', 'Wait', 'Machine', 'Tests'], ...a.jobs.map(jobRow)];
  return [
    `## Time${which}`,
    '',
    ...columns(total),
    '',
    ...(a.jobs.length > 0 ? [...columns(jobs), ''] : []),
  ];
}

function testLine(t: RepeatedTest): string {
  const browser = t.browser === null ? '' : ` [${text(t.browser)}]`;
  const where = t.file === '' ? '' : `${text(t.file)}: `;
  return `  - ${where}${text(t.title)}${browser} (${count(t.extraRuns, 'extra run')}, ${duration(t.extraMs)})`;
}

const more = (total: number, shown: number, what: string): string[] =>
  total > shown
    ? [`  - and ${count(total - shown, what)} more (--json lists them all)`]
    : [];

function groupLines(g: RepeatGroup, ciRuns: number): string[] {
  const over = ciRuns > 1 ? ` in ${g.ciRuns} of ${ciRuns} CI runs` : '';
  const labels = g.labels.length > 1 ? ` (${g.labels.join(', ')})` : '';
  return [
    `${count(g.tests.length, 'test')} ran in ${count(g.jobs.length, 'job')}: ${g.jobs.map(text).join(', ')}${labels}`,
    `  The extra runs took ${duration(g.extraMs)}${over}.`,
    ...g.tests.slice(0, TESTS).map(testLine),
    ...more(g.tests.length, TESTS, 'test'),
    '',
  ];
}

function groupsSection(
  title: string,
  groups: readonly RepeatGroup[],
  ciRuns: number,
): string[] {
  return [
    title,
    '',
    ...groups.slice(0, GROUPS).flatMap((g) => groupLines(g, ciRuns)),
    ...more(groups.length, GROUPS, 'group'),
  ];
}

function repeatSections(a: Audit): string[] {
  if (a.repeats === null || a.repeatsWithOtherLabel === null)
    return ['## Repeats', '', 'Repeats were not measured.', ''];
  const none = 'No test ran in more than one job of the same CI run.';
  const same =
    a.repeats.length > 0
      ? groupsSection('## Repeats', a.repeats, a.ciRuns)
      : [
          '## Repeats',
          '',
          a.repeatsWithOtherLabel.length > 0
            ? 'None with the same label.'
            : none,
          '',
        ];
  if (a.repeatsWithOtherLabel.length === 0) return same;
  const title =
    '## Same test, different "ran against" label (each can prove something different)';
  return [...same, ...groupsSection(title, a.repeatsWithOtherLabel, a.ciRuns)];
}

function labelSection(a: Audit): string[] {
  if (a.testTimeByLabel === null) return [];
  const rows = a.testTimeByLabel.map((l) => [
    l.label,
    duration(l.ms),
    count(l.tests, 'test run'),
  ]);
  return ['## What the test time ran against', '', ...columns(rows), ''];
}

const changeRow = (name: string, c: Change): string[] => [
  name,
  duration(c.beforeMs),
  duration(c.nowMs),
  c.verdict ?? 'no verdict',
];

function compareSection(c: Comparison): string[] {
  const rows = [
    [
      '',
      `Before (${count(c.runs.before, 'CI run')})`,
      `Now (${count(c.runs.now, 'CI run')})`,
      '',
    ],
    changeRow('Wait time', c.wait),
    changeRow('Machine time', c.machine),
    changeRow('Test time', c.test),
    changeRow('Time in repeats', c.repeats),
  ];
  const open = [c.wait, c.machine, c.test, c.repeats].some(
    (x) => x.verdict === null,
  );
  const why = `No verdict: that takes at least five CI runs with the number on each side.`;
  return [
    '## Before and after',
    '',
    ...columns(rows),
    '',
    ...(open ? [why, ''] : []),
  ];
}

export function renderAudit(a: Audit): string {
  const read = `${count(a.ciRuns, 'CI run')} read, ${count(a.checked, 'test run')}.`;
  return [
    '# CI audit',
    '',
    read,
    '',
    ...(a.compare === null ? [] : compareSection(a.compare)),
    ...timeSection(a),
    ...repeatSections(a),
    ...labelSection(a),
    '## Limits',
    '',
    ...a.notes.map((n) => `- ${text(n)}`),
  ].join('\n');
}
