/**
 * The `removed-tests` detector: tests switched off or deleted with no record,
 * or with one whose date has passed.
 *
 * The record is `.canary/quarantine.json`, and nothing here writes to it. A
 * deleted test is only visible in a diff, so that half needs `--base`.
 */

import { join, relative, sep } from 'node:path';

import {
  checkoutOf,
  diffSince,
  folderOf,
  onDisk,
  type Changes,
  type Since,
} from '../changes.js';
import { expiredIn, RECORD, type Dated } from './expired.js';
import {
  deletedIn,
  switchedOffIn,
  type Deleted,
  type SkipReport,
  type SwitchedOff,
} from './katana.js';
import type { Detector, DetectorFinding, DetectorResult } from '../types.js';

const NO_BASE = 'Deleted tests were not checked: that needs --base.';
const BASE_UNUSABLE = "it can't look for deleted tests without the base";

/** The scanned path, and how paths from the top of the checkout map onto it. */
interface Scope {
  /** The top of the checkout, where the ledger is. */
  top: string;
  /** The scanned path from `top`, or '' when it is `top`. */
  inside: string;
  has(file: string): boolean;
  /** Its absolute path, spelled the way the scanned path was given. */
  full(file: string): string;
}

function scopeOf(path: string): Scope {
  const top = checkoutOf(path) ?? folderOf(path);
  const inside = relative(onDisk(top), onDisk(path)).split(sep).join('/');
  const folder = inside === '' ? '' : `${inside}/`;
  const name = (file: string): string => file.normalize('NFC');
  return {
    top,
    inside,
    has: (file) => name(file) === inside || name(file).startsWith(folder),
    full: (file) =>
      name(file) === inside
        ? path
        : join(path, name(file).slice(folder.length)),
  };
}

const SAFE_WORD = /^[\w@%+=:,./-]+$/;
const quote = (word: string): string =>
  SAFE_WORD.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;

const switchedOff = (
  t: SkipReport['unledgered'][number],
  file: string,
): DetectorFinding => ({
  file,
  line: t.line ?? 1,
  rule: 'unrecorded-skip',
  anchor: t.test,
  problem: t.unit
    ? `This ${t.unit} is parked in ${t.marker}, where it never runs, and no record says so.`
    : `This test is switched off (${t.marker}), and no record says so.`,
  why: 'It checks nothing while it is off, and nobody is reminded to turn it back on.',
  fix: `Turn it back on. If it has to stay off, record it from the top of the repo: ${t.fix}`,
});

const focused = (t: SwitchedOff, file: string): DetectorFinding => ({
  file,
  line: t.line ?? 1,
  rule: 'focused-test',
  anchor: t.test,
  problem: `The ${t.marker} marker switches off every other test around this one.`,
  why: 'The run stays green while the other tests check nothing.',
  fix: "Remove the marker. A record can't excuse this one.",
});

const deleted = (t: Deleted, file: string, ref: string): DetectorFinding => ({
  file,
  line: t.line || 1,
  rule: 'deleted-test',
  anchor: t.name,
  problem:
    'This test, or group of tests, is gone, and no record says so.' +
    (t.possible_rename ? ` It may now be called "${t.possible_rename}".` : ''),
  why: 'What it checked may not be checked by anything now.',
  fix:
    'Put it back. If it was renamed or should go, commit, then record it from ' +
    `the top of the repo: BASE_REF=${quote(ref)} canary skills run canary-katana`,
});

const expired = (t: Dated, file: string): DetectorFinding => ({
  file,
  line: 1,
  rule: 'expired-quarantine',
  anchor: t.test,
  problem: `The quarantine on this ran until ${t.expiry}, and that date has passed.`,
  why: 'That was the day to look at it again. While it is off, it checks nothing.',
  fix: `Turn it back on and delete its entry from ${RECORD}. If it has to stay off, give the entry a later date.`,
});

type Part = Pick<DetectorResult, 'findings' | 'error' | 'notes'>;

function deletions(scope: Scope, since: Since, script?: string): Part {
  const { top } = scope;
  const report = deletedIn(diffSince(since, top), since.start, top, script);
  const missing = report.deleted.filter(
    (t) => scope.has(t.file) && !t.ledgered,
  );
  const unread = report.unread.find((file) => scope.has(file));
  return {
    findings: missing.map((t) => deleted(t, scope.full(t.file), since.ref)),
    error:
      unread && `it can't tell which tests ${unread} had before this change`,
  };
}

function deletionPart(
  scope: Scope,
  changes: Changes | null,
  script?: string,
): Part {
  if (changes === null) return { findings: [], notes: [NO_BASE] };
  if (!changes.since) return { findings: [], error: BASE_UNUSABLE };
  try {
    return deletions(scope, changes.since, script);
  } catch (err) {
    // A throw would also lose the skipped tests that were already found.
    const error = err instanceof Error ? err.message : String(err);
    return { findings: [], error };
  }
}

/** What the reader is told about the tests that are still in the tree. */
function skipPart(report: SkipReport, scope: Scope): DetectorResult {
  const focus = report.focused.map((t) => focused(t, scope.full(t.file)));
  // With no readable record, nothing can be called unrecorded.
  const off = report.error === undefined ? report.unledgered : [];
  return {
    checked: report.checked,
    findings: [...off.map((t) => switchedOff(t, scope.full(t.file))), ...focus],
    skipped: report.oversize.map((file) => ({
      name: file,
      reason: 'the file is too large to read',
    })),
    notScanned: report.nested_repos.map((dir) => scope.full(dir)),
    error: report.error,
  };
}

/** Adds the entries in `scope` whose date has passed, or can't be read. */
function withExpired(
  skips: DetectorResult,
  scope: Scope,
  now: Date,
): DetectorResult {
  const dates = expiredIn(scope.top, now);
  const past = dates.expired.filter((t) => scope.has(t.file));
  const unread = dates.unreadable.filter((t) => scope.has(t.file));
  return {
    ...skips,
    findings: [
      ...skips.findings,
      ...past.map((t) => expired(t, scope.full(t.file))),
    ],
    skipped: [
      ...skips.skipped,
      ...unread.map(({ name, reason }) => ({ name, reason })),
    ],
  };
}

/** Tests pass a broken script, or a clock. */
export const removedTestsDetector = (
  script?: string,
  now = (): Date => new Date(),
): Detector => ({
  name: 'removed-tests',
  unit: 'test file',
  run(path, changes): DetectorResult {
    const scope = scopeOf(path);
    const report = switchedOffIn(scope.inside || '.', scope.top, script);
    const read = skipPart(report, scope);
    if (read.error !== undefined) return read;
    const skips = withExpired(read, scope, now());
    const gone = deletionPart(scope, changes, script);
    return {
      ...skips,
      ...gone,
      findings: [...skips.findings, ...gone.findings],
    };
  },
});

export const removedTests = removedTestsDetector();
