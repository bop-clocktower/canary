/**
 * Runs the detectors and decides which findings fail the run: `baselined` when
 * a `--baseline` file holds it, `older` when it was there where the change
 * starts, and `new` for anything else.
 */

import { isAbsolute, relative, sep } from 'node:path';

import { EXIT_ABSTAINED } from '../core/gate-result.js';
import { alreadyThere, baseTree, type BaseTree } from './at-base.js';
import { changesSince, isTestSetup, type Changes } from './changes.js';
import type {
  BaseSummary,
  CheckedFinding,
  CheckReport,
  Detector,
  DetectorFinding,
  DetectorResult,
  DetectorSummary,
  FindingStatus,
  OpenBaseline,
} from './types.js';

export interface CheckRequest {
  /** Absolute path to scan. */
  path: string;
  cwd: string;
  detectors: Detector[];
  baselines: OpenBaseline[];
  base: string | undefined;
}

/** `path` as the reader would type it from `cwd`. */
function shown(path: string, cwd: string): string {
  const rel = relative(cwd, path);
  if (rel === '') return '.';
  if (isAbsolute(rel) || rel.split(sep)[0] === '..') return path;
  return rel.split(sep).join('/');
}

/**
 * Whether any baseline of this detector holds each finding. Every file is
 * asked about the whole list, so the same file passed twice allows no more.
 */
function heldFindings(
  detector: Detector,
  result: DetectorResult,
  baselines: OpenBaseline[],
): boolean[] {
  const ids = result.findings.map((f) => ({
    file: f.file,
    rule: f.rule,
    anchor: f.anchor,
  }));
  const answers = baselines
    .filter((b) => b.tool === detector.baselineTool)
    .map((b) => b.holds(ids));
  return ids.map((_, i) => answers.some((held) => held[i]));
}

function statusOf(
  file: string,
  held: boolean,
  changes: Changes | null,
): FindingStatus {
  if (held) return 'baselined';
  return changes === null || changes.touches(file) ? 'new' : 'older';
}

interface Ran {
  summary: DetectorSummary;
  findings: CheckedFinding[];
  notScanned: string[];
}

const message = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/**
 * The status of each finding. One in a changed file is `older` when the base
 * copy of that file has it too. A base it can't scan leaves it `new`, in a note.
 */
function statusesOf(
  detector: Detector,
  result: DetectorResult,
  held: boolean[],
  changes: Changes | null,
  base: BaseTree | null,
): { statuses: FindingStatus[]; note: string | null } {
  const statuses = result.findings.map((f, i) =>
    statusOf(f.file, held[i] === true, changes),
  );
  const fresh = statuses.flatMap((s, i) => (s === 'new' ? [i] : []));
  if (base === null || detector.needsCheckout || fresh.length === 0) {
    return { statuses, note: null };
  }
  try {
    const found = fresh.map((i) => result.findings[i] as DetectorFinding);
    const was = alreadyThere(detector, found, base);
    fresh.forEach((i, k) => {
      if (was[k]) statuses[i] = 'older';
    });
    return { statuses, note: null };
  } catch (e) {
    const note =
      `It couldn't scan the files at the base (${message(e)}), so every ` +
      'finding in a changed file counts as new.';
    return { statuses, note };
  }
}

/** One detector's part of the report. A crash becomes its `error`. */
function runOne(
  detector: Detector,
  request: CheckRequest,
  changes: Changes | null,
  base: BaseTree | null,
): Ran {
  const { name, unit } = detector;
  let result: DetectorResult;
  try {
    result = detector.run(request.path, changes);
  } catch (e) {
    const error = message(e);
    const none = { checked: 0, skipped: [], notes: [] };
    const summary = { name, unit, ...none, error };
    return { summary, findings: [], notScanned: [] };
  }
  const { checked, skipped, notScanned, notes = [], error = null } = result;
  const held = heldFindings(detector, result, request.baselines);
  const { statuses, note } = statusesOf(detector, result, held, changes, base);
  return {
    summary: {
      name,
      unit,
      checked,
      skipped,
      notes: note === null ? notes : [...notes, note],
      error,
    },
    findings: result.findings.map((f, i) => ({
      ...f,
      detector: name,
      file: shown(f.file, request.cwd),
      status: statuses[i] ?? 'new',
    })),
    notScanned: notScanned.map((dir) => shown(dir, request.cwd)),
  };
}

const baseSummary = (ref: string, { problem }: Changes): BaseSummary => ({
  ref,
  found: problem === null,
  reason: problem,
});

export function runCheck(request: CheckRequest): CheckReport {
  const { path, cwd, base } = request;
  const changes = base === undefined ? null : changesSince(base, path);
  const tree = changes?.since ? baseTree(changes) : null;
  let ran: Ran[];
  try {
    ran = request.detectors.map((d) => runOne(d, request, changes, tree));
  } finally {
    tree?.close();
  }
  return {
    path: shown(path, cwd),
    base: base && changes ? baseSummary(base, changes) : null,
    setupChanged: (changes?.paths ?? []).filter(isTestSetup),
    detectors: ran.map((r) => r.summary),
    notScanned: [...new Set(ran.flatMap((r) => r.notScanned))],
    findings: ran.flatMap((r) => r.findings),
  };
}

export const withStatus = (
  report: CheckReport,
  status: FindingStatus,
): CheckedFinding[] => report.findings.filter((f) => f.status === status);

/** It finished and read at least one test. */
export const gaveAnswer = (d: DetectorSummary): boolean =>
  d.error === null && Number.isSafeInteger(d.checked) && d.checked > 0;

/** The detectors that did not finish, or read no test. */
export const silentDetectors = (report: CheckReport): DetectorSummary[] =>
  report.detectors.filter((d) => !gaveAnswer(d));

/** 1 for a new finding, 3 when a detector gave no answer, else 0. */
export function exitCodeOf(report: CheckReport): number {
  if (withStatus(report, 'new').length > 0) return 1;
  const answered = report.detectors.length > 0;
  return answered && silentDetectors(report).length === 0 ? 0 : EXIT_ABSTAINED;
}
