/**
 * Playwright `json` reporter -> a v2 history run (#956).
 *
 * The walk and the status classification mirror canary-test-reporter's
 * `parse.mjs` (`classify`, suite-path naming), so two canary readers of one
 * report agree on what passed and what flaked. The skill CLI is self-contained
 * and cannot be imported by the engine, hence a second, engine-side reader.
 *
 * What this adds over that parser, because the store needs it:
 *   - a `[project]` suffix on the test name, so one spec run on two browsers
 *     keeps two histories instead of merging into one;
 *   - per-test `duration_ms` as the SUM of every attempt (retries cost the
 *     suite real time), and a run `duration_ms` from `stats.duration`, which is
 *     wall clock -- Playwright runs workers in parallel, so the sum of tests
 *     overstates it;
 *   - a failed row per top-level error (#1411), so a run that broke outside any
 *     test is not stored as clean or dropped as empty.
 *
 * Validation is the caller's job (`../run-recorder.ts` `validateBuiltRun`); this
 * module only imports the schema and its own error rows, so the two files cannot
 * form an import cycle.
 */
import { ownLabel } from '../../core/ran-against.js';
import { clipFailureText } from '../../util/redact.js';
import {
  countTopLevelErrors,
  ERROR_TEXT_LIMIT,
  errorRows,
} from './playwright-errors.js';
import {
  makeRunId,
  type RecordContext,
  type RowContext,
  type RunInput,
  type TestResultInput,
} from '../schema.js';

interface PwAttempt {
  status?: string;
  duration?: number;
  error?: { message?: string };
  errors?: { message?: string }[];
}

interface PwLocation {
  file?: string;
}

interface PwTest {
  title?: string;
  status?: string;
  expectedStatus?: string;
  projectName?: string;
  location?: PwLocation;
  results?: PwAttempt[];
  annotations?: { type?: string; description?: string }[];
}

interface PwSpec {
  title?: string;
  file?: string;
  location?: PwLocation;
  tests?: PwTest[];
}

interface PwSuite {
  title?: string;
  file?: string;
  suites?: PwSuite[];
  specs?: PwSpec[];
}

interface PwReport {
  stats?: { duration?: unknown; startTime?: unknown };
  suites?: PwSuite[];
}

/** One test with the suite context its name and file are resolved from. */
interface PwEntry {
  test: PwTest;
  spec: PwSpec;
  suitePath: string[];
  suiteFile: string;
}

/** A top-level `suites` array. The vitest check runs first in the caller. */
export function isPlaywrightReport(parsed: object): boolean {
  return Array.isArray((parsed as PwReport).suites);
}

function walkSuite(
  suite: PwSuite,
  parentPath: string[],
  parentFile: string,
  out: PwEntry[],
): void {
  const suitePath = suite.title ? [...parentPath, suite.title] : parentPath;
  const suiteFile = suite.file || parentFile;
  for (const child of suite.suites ?? []) {
    walkSuite(child, suitePath, suiteFile, out);
  }
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      out.push({ test, spec, suitePath, suiteFile });
    }
  }
}

function collectEntries(parsed: unknown): PwEntry[] {
  const out: PwEntry[] = [];
  for (const suite of (parsed as PwReport).suites ?? []) {
    walkSuite(suite, [], '', out);
  }
  return out;
}

export function countPlaywrightResults(parsed: unknown): number {
  return collectEntries(parsed).length + countTopLevelErrors(parsed);
}

function isPassing(status: string | undefined): boolean {
  return status === 'passed' || status === 'expected';
}

/** Playwright -> canary status, as `parse.mjs` `classify`. A failure is flaky
 * only if an attempt met `expectedStatus`; a test.fail() pass is not (#1194). */
function classify(test: PwTest, attempts: PwAttempt[]): string {
  const { status, expectedStatus = 'passed' } = test;
  if (status === 'skipped' || status === 'pending') return 'skipped';
  if (isPassing(status)) return 'passed';
  if (status === 'flaky') return 'flaky';
  return attempts.some((a) => a.status === expectedStatus) ? 'flaky' : 'failed';
}

function testName(entry: PwEntry): string {
  const specTitle = entry.spec.title ?? '';
  const parts = [...entry.suitePath, specTitle];
  const title = entry.test.title;
  if (title && title !== specTitle) parts.push(title);
  const name = parts.filter((p) => p !== '').join(' > ');
  const project = entry.test.projectName;
  return project ? `${name} [${project}]` : name;
}

function testFile(entry: PwEntry): string {
  return (
    entry.spec.file ||
    entry.test.location?.file ||
    entry.spec.location?.file ||
    entry.suiteFile
  );
}

function errorText(
  attempts: PwAttempt[],
  clean: RowContext['clean'],
): string | undefined {
  // The last attempt carrying one (G8): a flake's last failure, not its pass.
  const message = attempts
    .map((a) => a.error?.message ?? a.errors?.[0]?.message)
    .filter((m) => m !== undefined)
    .pop();
  return message === undefined
    ? undefined
    : clipFailureText(String(message), ERROR_TEXT_LIMIT, clean);
}

function sumDurations(attempts: PwAttempt[]): number {
  let total = 0;
  for (const a of attempts) {
    if (typeof a.duration === 'number') total += a.duration;
  }
  return Math.round(total);
}

function toResultRow(entry: PwEntry, ids: RowContext): TestResultInput {
  const attempts = entry.test.results ?? [];
  const status = classify(entry.test, attempts);
  const failing = status === 'failed' || status === 'flaky';
  const error = failing ? errorText(attempts, ids.clean) : undefined;
  const own = ownLabel(
    (entry.test.annotations ?? [])
      .filter((a) => a.type === 'ran-against')
      .map((a) => a.description),
  );
  return {
    run_id: ids.runId,
    suite: ids.suite,
    repo: ids.repo,
    test_name: testName(entry),
    test_file: testFile(entry),
    status,
    duration_ms: sumDurations(attempts),
    ...(error === undefined ? {} : { error_text: error }),
    ...(own === undefined ? {} : { ran_against: own }),
  };
}

function startedMs(report: PwReport, nowMs: number): number {
  const raw = report.stats?.startTime;
  const ms = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(ms) ? ms : nowMs;
}

function runDuration(report: PwReport, results: TestResultInput[]): number {
  const raw = report.stats?.duration;
  // A non-positive wall clock on a report with tests is not a measurement.
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  return results.reduce((n, r) => n + (r.duration_ms ?? 0), 0);
}

/** Convert a parsed Playwright JSON report into a run + its per-test rows. */
export function buildRunFromPlaywrightReport(
  parsed: unknown,
  ctx: RecordContext,
): { run: RunInput; results: TestResultInput[] } {
  const report = parsed as PwReport;
  const started = startedMs(report, ctx.nowMs);
  const runId =
    ctx.runId ??
    makeRunId(ctx.suite, ctx.commitSha, Math.floor(started / 1000));
  const ids = { ...ctx, runId };
  const results = [
    ...collectEntries(parsed).map((e) => toResultRow(e, ids)),
    ...errorRows(parsed, ids),
  ];
  const count = (status: string): number =>
    results.filter((r) => r.status === status).length;

  const run: RunInput = {
    run_id: runId,
    suite: ctx.suite,
    repo: ctx.repo,
    branch: ctx.branch,
    commit_sha: ctx.commitSha,
    // `+00:00`, not `Z`: the store's timestamps sort as strings.
    timestamp: new Date(started).toISOString().replace('Z', '+00:00'),
    total: results.length,
    passed: count('passed'),
    failed: count('failed'),
    flaky: count('flaky'),
    skipped: count('skipped'),
    duration_ms: runDuration(report, results),
  };
  return { run, results };
}
