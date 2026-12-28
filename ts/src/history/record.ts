/**
 * TypeScript types for the v2 run-history record schema.
 *
 * RunRecord + TestResult as persisted, one
 * JSON object per line, in `test-results/reports/history-v2.jsonl`.
 *
 * Every row the store writes now carries its own `schema_version` (#701) — the
 * version guard can only refuse data it can identify, and before the stamp the
 * store's own history was the one thing it could never check.
 *
 * A row with no version is a **legacy row**, written before that stamp landed.
 * It is resolved to `LEGACY_UNVERSIONED_SCHEMA_VERSION`, not to "current" — see
 * `resolveSchemaVersion` for why the difference is load-bearing.
 */

import type { OrderOutcome, ReplayContext } from './keys/replay-record.js';

/** The schema version every writer stamps. */
export const SCHEMA_VERSION = 3;

/** Accepted versions: v3 only ADDED optional fields, so v2 reads unchanged (ADR 0030). */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [2, 3];

/**
 * The version an unstamped row was actually written at.
 *
 * **A frozen literal, never an alias of `SCHEMA_VERSION`.** Unversioned rows
 * can only be v2: v2 is the sole version this store has ever had (the earlier
 * "v1" lived in a differently-named file), and from #701 onward every row is
 * stamped. So the value is a historical fact, not a default.
 *
 * Aliasing it to `SCHEMA_VERSION` would recreate the #701 bug on the day the
 * version bumps: legacy v2 rows would be read as v3 and silently
 * misinterpreted, which is precisely the guard's purpose to prevent.
 */
export const LEGACY_UNVERSIONED_SCHEMA_VERSION = 2;

/**
 * The version a record should be read as.
 *
 * Deliberately conservative: an unversioned row resolves to the version it was
 * written at, so the next `SCHEMA_VERSION` bump makes the reader **refuse**
 * legacy rows loudly rather than reinterpret them under new semantics. That
 * bump therefore has to ship a migration (rewrite the file with a stamp, or add
 * an explicit upgrade path) — which is the point.
 */
export function resolveSchemaVersion(record: RunRecord): number {
  return record.schema_version ?? LEGACY_UNVERSIONED_SCHEMA_VERSION;
}

export interface TestResultRecord {
  test_name: string;
  status: string;
  suite?: string;
  test_file?: string;
  area?: string | null;
  failure_category?: string | null;
  error_text?: string | null;
  retry_count?: number;
  /** Absent on rows written before `history record` (#538/#956) wrote it. */
  duration_ms?: number | null;
  start_index?: number; // v3 (#461): file start rank, absent = not recorded
  /** ADR 0057. Null: the label was not valid. Any string: a file can hold one. */
  ran_against?: string | null;
}

export interface RunRecord {
  /** ADR 0057: absent = nobody said. */
  ran_against?: string;
  run_id: string;
  suite: string;
  branch?: string;
  commit_sha?: string;
  timestamp?: string;
  total?: number;
  passed?: number;
  failed?: number;
  flaky?: number;
  skipped?: number;
  /**
   * Wall-clock run duration. Optional: legacy rows carry none, and
   * `canary ci-ready` skips suite runtime rather than scoring them as zero.
   */
  duration_ms?: number | null;
  /**
   * Which reader produced this run (#604). Read-time surfaces need it to tell
   * a MEASURED zero retry-flakes from a STRUCTURAL one: only the Playwright
   * and JUnit readers can emit the `flaky` status at all. Absent on legacy
   * rows, which count as unknown capability -- never as measurable.
   */
  reporter_format?: string | null;
  /**
   * Stamped by every writer since #701. Absent only on legacy rows, which
   * resolve to `LEGACY_UNVERSIONED_SCHEMA_VERSION`; any version this build does
   * not understand throws.
   */
  schema_version?: number;
  replay?: ReplayContext; // v3 (#461): absent on older rows
  order?: OrderOutcome; // #460: runs recorded with --order-plan
  tests?: TestResultRecord[];
}

/** One entry of a per-test timeline (query_timeline output). */
export interface TimelineEntry {
  run_id: string;
  suite: string;
  branch: string;
  commit_sha: string;
  timestamp: string;
  status: string;
  failure_category: string | null;
  error_text: string | null;
  retry_count: number;
}
