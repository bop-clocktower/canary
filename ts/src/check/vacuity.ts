/**
 * The `vacuity` detector: tests that pass without proving anything. It calls
 * the scanner behind `canary vacuity-check`, so the two can't disagree.
 */

import type { SkipEntry } from '../core/gate-result.js';
import { SCANNABLE_DESC, collectTestFiles, isDir } from '../core/test-files.js';
import { scanVacuity, type VacuityFinding } from '../core/vacuity-scanner.js';
import type {
  Detector,
  DetectorFinding,
  DetectorResult,
  Unchecked,
} from './types.js';

const WHY: Record<VacuityFinding['rule'], string> = {
  'VAC-001': 'It passes whatever the code does, so it can never catch a bug.',
  'VAC-002':
    'The code it is meant to cover can break and this test still passes.',
  'VAC-003': 'It still passes when the code fails before doing any work.',
  'VAC-005':
    'The test made that value itself, so the code can be wrong and it still passes.',
};

const toFinding = (f: VacuityFinding): DetectorFinding => ({
  file: f.file,
  line: f.line,
  rule: f.rule,
  anchor: f.test,
  problem: f.message,
  why: WHY[f.rule],
  fix: f.suggestion,
});

/** Drops the rule codes from the name, so two skips of one test share it. */
const toUnchecked = ({ name, reason }: SkipEntry): Unchecked => ({
  name: name.replace(/ VAC-\d+(?:\/VAC-\d+)*(?= \()/, ''),
  reason,
});

function run(path: string): DetectorResult {
  const notScanned: string[] = [];
  const files = isDir(path)
    ? collectTestFiles(path, (dir) => notScanned.push(dir))
    : [path];
  const scans = files.map((file) => scanVacuity(file));
  const skipped = scans.flatMap((s) => (s.skipped ?? []).map(toUnchecked));
  if (files.length === 0) {
    const reason = `no test file matched (looked for ${SCANNABLE_DESC})`;
    skipped.push({ name: path, reason });
  }
  return {
    checked: scans.reduce((n, s) => n + s.checked, 0),
    findings: scans.flatMap((s) => s.findings.map(toFinding)),
    skipped,
    notScanned,
  };
}

export const vacuity: Detector = {
  name: 'vacuity',
  baselineTool: 'canary vacuity-check',
  unit: 'test',
  run,
};
