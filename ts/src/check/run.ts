/**
 * Runs the detectors and decides which findings fail the run: `baselined` when
 * a `--baseline` file holds it, `older` when it is in a file the change did not
 * touch, and `new` for anything else.
 */

import { isAbsolute, relative, sep } from 'node:path';

import { EXIT_ABSTAINED } from '../core/gate-result.js';
import { changesSince, isTestSetup, type Changes } from './changes.js';
import type {
  BaseSummary,
  CheckedFinding,
  CheckReport,
  Detector,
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

/** One detector's part of the report. A crash becomes its `error`. */
function runOne(
  detector: Detector,
  request: CheckRequest,
  changes: Changes | null,
): Ran {
  const { name, unit } = detector;
  let result: DetectorResult;
  try {
    result = detector.run(request.path, changes);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const none = { checked: 0, skipped: [], notes: [] };
    const summary = { name, unit, ...none, error };
    return { summary, findings: [], notScanned: [] };
  }
  const { checked, skipped, notScanned, notes = [], error = null } = result;
  const held = heldFindings(detector, result, request.baselines);
  return {
    summary: { name, unit, checked, skipped, notes, error },
    findings: result.findings.map((f, i) => ({
      ...f,
      detector: name,
      file: shown(f.file, request.cwd),
      status: statusOf(f.file, held[i] === true, changes),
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
  const ran = request.detectors.map((d) => runOne(d, request, changes));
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
