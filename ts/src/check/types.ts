/** The shapes `canary check` passes between its detectors and its report. */

import type { FindingIdentity } from '../core/scan-baseline.js';

/** A baseline file matched to the tool that wrote it. */
export interface OpenBaseline {
  tool: string;
  /** For each finding, whether the file already holds it. */
  holds(findings: FindingIdentity[]): boolean[];
}

/** One problem in one test, in words a reader needs no manual for. */
export interface DetectorFinding {
  /** Absolute path. */
  file: string;
  line: number;
  rule: string;
  test: string;
  problem: string;
  why: string;
  fix: string;
}

/** A test a detector read but could not judge, and the reason. */
export interface Unchecked {
  name: string;
  reason: string;
}

export interface DetectorResult {
  /** Tests scanned. Zero is never a pass. */
  checked: number;
  findings: DetectorFinding[];
  skipped: Unchecked[];
  /** Folders inside the path that are other git checkouts, left out. */
  notScanned: string[];
}

export interface Detector {
  /** The name `--only` takes. */
  name: string;
  /** The `tool` its baseline files carry. */
  baselineTool: string;
  /** Scan an absolute path. A throw is a crash, and `check` reports it. */
  run(path: string): DetectorResult;
}

/**
 * `new` fails the run. `older` is in a file this change did not touch, and
 * `baselined` is held by a `--baseline` file.
 */
export type FindingStatus = 'new' | 'older' | 'baselined';

export interface CheckedFinding extends DetectorFinding {
  detector: string;
  status: FindingStatus;
}

export interface DetectorSummary {
  name: string;
  checked: number;
  skipped: Unchecked[];
  /** Why it gave no result, or null when it ran. */
  error: string | null;
}

export interface BaseSummary {
  ref: string;
  found: boolean;
  /** Why the base could not be used. */
  reason: string | null;
}

export interface CheckReport {
  /** The path that was scanned, as the reader sees it. */
  path: string;
  /** Null when no `--base` was given. */
  base: BaseSummary | null;
  /** Changed files that can affect tests the change did not touch. */
  setupChanged: string[];
  detectors: DetectorSummary[];
  notScanned: string[];
  findings: CheckedFinding[];
}
