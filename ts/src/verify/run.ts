/** Run the tests of the journeys a change needs, and judge each journey. */
import { join, resolve } from 'node:path';

import { readTextOrNull } from '../core/fs-glob.js';
import {
  checkLabels,
  type LabelCheck,
} from '../coverage-map/results/mock-check.js';
import type { Plan } from './plan.js';
import {
  readReport,
  safeLines,
  stampOf,
  type ReportRead,
  type TestRow,
} from './report.js';
import { escape, hider, type Hide } from './secrets.js';
import { runLimited, type Ended, type StopSignal } from './spawn.js';
import {
  judge,
  otherFiles,
  type JourneyResult,
  type OtherFile,
} from './verdict.js';

/** What the command did. */
export interface CommandRun {
  exitCode: number | null;
  timedOut: boolean;
  /** Why its report proves nothing, or null. */
  problem: string | null;
  failedWithoutFile: TestRow[];
  passedWithoutFile: number;
  otherFiles: OtherFile[];
  /** The end of what it printed, when nothing else explains a failure. */
  output: string[];
}

export interface Judged {
  kind: 'judged';
  proved: boolean;
  journeys: JourneyResult[];
  /** Null when no needed journey has a test, so nothing was started. */
  run: CommandRun | null;
  labels: LabelCheck;
}

export type RunOutcome =
  | Judged
  | { kind: 'not-needed' }
  | { kind: 'unset'; names: string[] }
  | { kind: 'cant-start'; why: string }
  | { kind: 'interrupted'; signal: StopSignal };

interface Deps {
  root: string;
  env: NodeJS.ProcessEnv;
  /** Called once, just before the command starts. */
  starting(files: number, minutes: number): void;
}

const OUTPUT_LINES = 30;

export async function runPlan(plan: Plan, deps: Deps): Promise<RunOutcome> {
  const { settings } = plan;
  const needed = plan.journeys.filter((j) => j.needed);
  if (needed.length === 0) return { kind: 'not-needed' };
  const files = [...new Set(needed.flatMap((j) => j.tests))].sort();
  const names = settings.env.filter((n) => (deps.env[n] ?? '').trim() === '');
  if (names.length > 0) return { kind: 'unset', names };
  // With no file named, a runner runs everything.
  if (files.length === 0) return judged(plan, [], null);

  const path = resolve(deps.root, settings.report);
  const before = stampOf(path);
  deps.starting(files.length, settings.minutes);
  const startedMs = Date.now();
  const command = [
    ...settings.command,
    ...files.map(asArgument(settings.command)),
  ];
  const { root: cwd, env } = deps;
  const { minutes } = settings;
  const ended = await runLimited(command, { cwd, env, minutes });
  if (ended.kind !== 'ended') return ended;

  const hide = hider(settings.env, env);
  const report = readReport({
    path,
    shown: settings.report,
    root: cwd,
    before,
    startedMs,
    ranAgainst: settings.ranAgainst,
    hide,
  });
  const asked = new Set(files);
  const rows = report.problem === null ? report.rows : [];
  const checked = checkLabels(
    rows.filter((r) => asked.has(r.file)),
    (rel) => readTextOrNull(join(cwd, rel)),
  );
  const run = commandRun(ended, report, asked, hide);
  return judged(plan, checked.rows, run, checked.labels);
}

/** Playwright reads a file argument as a pattern; the others as a path. */
function asArgument(command: readonly string[]): (file: string) => string {
  const named = (what: RegExp): boolean => command.some((a) => what.test(a));
  const pattern =
    named(/\bplaywright\b/i) && !named(/\b(?:pytest|vitest|jest)\b/i);
  return (file) => {
    const dash = file.startsWith('-');
    if (pattern) return `${dash ? '/' : ''}${escape(file)}`;
    return `${dash ? './' : ''}${file}`;
  };
}

function commandRun(
  { exitCode, timedOut, output }: Extract<Ended, { kind: 'ended' }>,
  report: ReportRead,
  asked: ReadonlySet<string>,
  hide: Hide,
): CommandRun {
  const read = report.problem === null;
  const { rows, loose } = read ? report : { rows: [], loose: [] };
  const failed = (r: TestRow): boolean => r.outcome === 'fail';
  const explained = rows.some(failed) || loose.some(failed);
  const show = !read || timedOut || (exitCode !== 0 && !explained);
  return {
    exitCode,
    timedOut,
    problem: report.problem,
    failedWithoutFile: loose.filter(failed),
    passedWithoutFile: loose.filter((r) => r.outcome === 'pass').length,
    otherFiles: otherFiles(rows, asked).map((o) => ({
      ...o,
      file: hide(o.file, 300),
    })),
    output: show ? safeLines(output, hide).slice(-OUTPUT_LINES) : [],
  };
}

const NO_LABELS: LabelCheck = {
  labelled: 0,
  disputes: [],
  unreadable: [],
  unchecked: [],
  invalid: [],
};

function judged(
  plan: Plan,
  rows: readonly TestRow[],
  run: CommandRun | null,
  labels = NO_LABELS,
): Judged {
  const journeys = plan.journeys
    .filter((j) => j.needed)
    .map((j) => judge(j, rows, run?.timedOut ?? false));
  const clean =
    run !== null &&
    run.exitCode === 0 &&
    !run.timedOut &&
    run.failedWithoutFile.length === 0;
  const proved = clean && journeys.every((j) => j.verdict === 'proved');
  return { kind: 'judged', proved, journeys, run, labels };
}
