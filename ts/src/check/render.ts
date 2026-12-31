/** The two forms of a `canary check` report: text for people, and JSON. */

import { text } from '../core/hardening/human.js';
import { exitCodeOf, gaveAnswer, silentDetectors, withStatus } from './run.js';
import type {
  CheckedFinding,
  CheckReport,
  DetectorSummary,
  FindingStatus,
} from './types.js';

/** Setup files named before the rest become a count. */
const SETUP_SHOWN = 3;

const count = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? '' : 's'}`;

const findingLines = (f: CheckedFinding): string[] => [
  `${text(f.file)}:${f.line}  ${text(f.test)}`,
  `  Problem: ${text(f.problem)}`,
  `  Why it matters: ${text(f.why)}`,
  `  What to do: ${text(f.fix)}`,
  '',
];

function baseLines({ base, setupChanged }: CheckReport): string[] {
  if (base?.found === false) {
    return [
      `Can't compare with ${text(base.ref)}: ${text(base.reason ?? '')}. Everything was scanned and every finding counts.`,
    ];
  }
  if (setupChanged.length === 0) return [];
  const names = setupChanged.slice(0, SETUP_SHOWN).map((p) => text(p));
  const more = setupChanged.length - names.length;
  const list = names.join(', ') + (more > 0 ? ` and ${more} more` : '');
  return [
    `Test setup changed (${list}). That can affect tests in files this PR didn't change, so everything was scanned.`,
  ];
}

/** Findings that don't fail the run are counts, never a list. */
function countLines(report: CheckReport): string[] {
  const older = withStatus(report, 'older').length;
  const known = withStatus(report, 'baselined').length;
  const lines: string[] = [];
  if (older > 0) {
    lines.push(
      `${count(older, 'older finding')} in files this PR didn't change.`,
    );
  }
  if (known > 0)
    lines.push(`${count(known, 'finding')} already in a baseline.`);
  return lines;
}

/**
 * What was left out. A reason names the rule it comes from, so text gives the
 * count and `--json` gives the reasons.
 */
function leftOutLines({ detectors, notScanned, path }: CheckReport): string[] {
  const partly = new Set(
    detectors.filter(gaveAnswer).flatMap((d) => d.skipped.map((s) => s.name)),
  ).size;
  const nested = notScanned.length;
  const where = `${count(nested, 'git checkout')} inside ${text(path)}`;
  return [
    ...(partly > 0
      ? [`Only partly checked: ${partly} (--json says which and why).`]
      : []),
    ...(nested > 0 ? [`Not scanned: ${where}.`] : []),
  ];
}

/** Why a detector gave no answer. */
function silentLines(d: DetectorSummary): string[] {
  if (d.error !== null) {
    return [`${text(d.name)} did not finish: ${text(d.error)}`];
  }
  const reasons = [...new Set(d.skipped.map((s) => s.reason))];
  return [
    `${text(d.name)} checked no tests.`,
    ...reasons.map((reason) => `  ${text(reason)}`),
  ];
}

/** The largest count, because every detector reads the same tests. */
const testsChecked = (report: CheckReport): number =>
  Math.max(0, ...report.detectors.map((d) => d.checked || 0));

function verdict(report: CheckReport): string {
  const tests = count(testsChecked(report), 'test');
  const fresh = withStatus(report, 'new').length;
  if (fresh > 0) return `${count(fresh, 'new finding')} in ${tests}.`;
  return exitCodeOf(report) === 0
    ? `No new findings in ${tests}.`
    : 'Abstained: not every check gave an answer, so this is not a pass.';
}

export const renderCheck = (report: CheckReport): string =>
  [
    ...withStatus(report, 'new').flatMap(findingLines),
    ...baseLines(report),
    ...countLines(report),
    ...leftOutLines(report),
    ...silentDetectors(report).flatMap(silentLines),
    verdict(report),
  ].join('\n');

export function checkJson(report: CheckReport): Record<string, unknown> {
  const n = (status: FindingStatus): number =>
    withStatus(report, status).length;
  return {
    ...report,
    checked: testsChecked(report),
    abstained: silentDetectors(report).length > 0,
    counts: { new: n('new'), older: n('older'), baselined: n('baselined') },
  };
}
