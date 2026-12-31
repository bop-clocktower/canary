/** The shapes `canary check` passes between its detectors and its report. */

import type { FindingIdentity } from '../core/scan-baseline.js';
import type { Changes } from './changes.js';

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
  /**
   * What the finding is on: the test's name, or the source line when it isn't
   * about one test. A baseline knows a finding by its file, rule and anchor.
   */
  anchor: string;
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
  /** How many it read, in the detector's `unit`. Zero is never a pass. */
  checked: number;
  findings: DetectorFinding[];
  skipped: Unchecked[];
  /** Folders inside the path that are other git checkouts, left out. */
  notScanned: string[];
  /** Why part of the work was not done. Never a pass, but findings count. */
  error?: string | undefined;
  /** What it does not look for in a run like this one. */
  notes?: string[] | undefined;
}

/** What a detector counts. A file scan can't say how many tests it read. */
export type Unit = 'test' | 'test file';

export interface Detector {
  /** The name `--only` takes. */
  name: string;
  /** The `tool` its baseline files carry. Absent when it takes none. */
  baselineTool?: string;
  unit: Unit;
  /**
   * It reads the checkout itself, so the base copy of a file can't be scanned
   * on its own. Every finding of its in a changed file counts as new.
   */
  needsCheckout?: boolean;
  /**
   * Scan an absolute path. A throw is a crash, and `check` reports it.
   * `changes` is null when no `--base` was given.
   */
  run(path: string, changes: Changes | null): DetectorResult;
}

/**
 * `new` fails the run. `older` was already there where the change starts: in a
 * file it did not touch, or in the base copy of one it did. `baselined` is held
 * by a `--baseline` file.
 */
export type FindingStatus = 'new' | 'older' | 'baselined';

export interface CheckedFinding extends DetectorFinding {
  detector: string;
  status: FindingStatus;
}

export interface DetectorSummary {
  name: string;
  unit: Unit;
  checked: number;
  skipped: Unchecked[];
  notes: string[];
  /** Why it gave no result or only part of one, or null when it finished. */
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
