/**
 * Runs the shipped katana script for `removed-tests` and reads its two JSON
 * reports. A report that is missing a part is a throw, never an empty one.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseJson, runScript, shippedScript } from '../shipped-script.js';

const KATANA = shippedScript('katana');

/** A test that is off, or one whose marker switches the others off. */
export interface SwitchedOff {
  file: string;
  test: string;
  marker: string;
  /** Absent for a whole file that is parked. */
  line?: number;
  /** What a parked file holds: a `collection` or a `flow`. */
  unit?: string;
}

export interface SkipReport {
  checked: number;
  /** `fix` is the command that records it. */
  unledgered: (SwitchedOff & { fix: string })[];
  focused: SwitchedOff[];
  oversize: string[];
  nested_repos: string[];
  /** Why the ledger could not be read. */
  error?: string;
}

export interface Deleted {
  file: string;
  name: string;
  kind: string;
  line: number;
  ledgered: boolean;
  possible_rename?: string;
}

interface DiffReport {
  captured: Deleted[];
  malformed_files?: string[];
  renamed_out?: { from: string; read: boolean }[];
}

const unknownFormat = (): never => {
  throw new Error('its output has an unknown format');
};

/** Whether `value` is a list whose items all have text under each of `keys`. */
const listWith = (value: unknown, keys: string[]): boolean =>
  Array.isArray(value) &&
  value.every((item: Record<string, unknown> | null) =>
    keys.every((key) => typeof item?.[key] === 'string'),
  );

const TEST = ['file', 'test', 'marker'];

function parseSkipReport(stdout: string): SkipReport {
  const v = parseJson(stdout) as Partial<SkipReport> | null;
  const ok =
    typeof v?.checked === 'number' &&
    listWith(v.unledgered, [...TEST, 'fix']) &&
    listWith(v.focused, TEST) &&
    Array.isArray(v.oversize) &&
    Array.isArray(v.nested_repos);
  return ok ? (v as SkipReport) : unknownFormat();
}

/** The tests under `path`, given from `top`, that are off with no record. */
export function switchedOffIn(
  path: string,
  top: string,
  script = KATANA,
): SkipReport {
  const args = ['--check', '--json', '--', path];
  // 1 is a finding, and 3 is a ledger or a path it could not read.
  const options = { cwd: top, answers: [1, 3] };
  return parseSkipReport(runScript(script, args, options));
}

/** The tests a change deleted, and the files katana could not be sure of. */
export interface DiffResult {
  deleted: Deleted[];
  unread: string[];
}

function parseDiffReport(stdout: string): DiffResult {
  const v = parseJson(stdout) as Partial<DiffReport> | null;
  if (!listWith(v?.captured, ['file', 'name', 'kind'])) return unknownFormat();
  const { captured, malformed_files, renamed_out } = v as DiffReport;
  const deleted = captured.filter((d) => d.kind === 'removed');
  // Absent when the ledger can't be read. That must not read as "no record".
  if (deleted.some((d) => typeof d.ledgered !== 'boolean')) unknownFormat();
  const lost = (renamed_out ?? []).filter((r) => !r.read).map((r) => r.from);
  return { deleted, unread: [...(malformed_files ?? []), ...lost] };
}

/** What `diff`, which starts from the commit `start`, deletes. */
export function deletedIn(
  diff: string,
  start: string,
  top: string,
  script = KATANA,
): DiffResult {
  if (diff === '') return { deleted: [], unread: [] };
  const dir = mkdtempSync(join(tmpdir(), 'canary-check-'));
  try {
    const file = join(dir, 'change.diff');
    writeFileSync(file, diff);
    const args = ['--json', '--no-write', '--diff-file', file];
    // A diff names no commit. This is the one its old files are read from.
    const env = { BASE_REF: start };
    return parseDiffReport(runScript(script, args, { cwd: top, env }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
