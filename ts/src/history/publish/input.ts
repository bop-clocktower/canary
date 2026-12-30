/**
 * Read the NDJSON file `history push` / `history migrate` was pointed at
 * (#2084), and name a v1 entry's run. The file was written by something else, so every way it can be
 * unreadable is an answer here and never a stack trace. The caller owns the
 * exit code; this module stays below the CLI layer.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { ReportReadError } from '../formats/report-file.js';
import { makeRunId } from '../schema.js';

export type Entry = Record<string, unknown>;

/** The file's entries in order, and the 1-based numbers of its corrupt lines. */
export interface EntryFile {
  entries: Entry[];
  corrupt: number[];
}

const isObject = (v: unknown): v is Entry =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Absent and null both read as "not recorded", as the commands treat them. */
const isTextOrAbsent = (v: unknown): boolean =>
  v === undefined || v === null || typeof v === 'string';

/** Every field the commands read as text or as a list of tests is one. */
function isEntry(v: unknown): v is Entry {
  if (!isObject(v)) return false;
  const tests = v['tests'] ?? [];
  return (
    ['timestamp', 'commit_short'].every((f) => isTextOrAbsent(v[f])) &&
    Array.isArray(tests) &&
    tests.every(isObject)
  );
}

function parseEntry(line: string): Entry | null {
  try {
    const value: unknown = JSON.parse(line);
    return isEntry(value) ? value : null;
  } catch {
    return null;
  }
}

/** Throws a `ReportReadError` when the file cannot be read at all. */
export function readEntries(file: string): EntryFile {
  let content: string;
  try {
    content = readFileSync(file, 'utf-8');
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException;
    if (code === 'ENOENT') throw new ReportReadError('Not found:', file);
    throw new ReportReadError('Could not be read:', `${file} (${message})`);
  }
  const out: EntryFile = { entries: [], corrupt: [] };
  content.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const entry = parseEntry(line);
    if (entry) out.entries.push(entry);
    else out.corrupt.push(i + 1);
  });
  return out;
}

/**
 * The run_id for one v1 entry (#1298). A timestamped entry keeps the Python
 * `make_run_id` shape. An untimestamped one used to take the CURRENT second,
 * so two of them for one commit collided (the store kept one, the command
 * counted two) and every re-migration minted fresh ids. It now carries a hash
 * of the entry's canonical content: distinct entries get distinct ids, and the
 * same entry gets the same id wherever it sits in whichever file, so
 * re-migrating is a no-op, as `pushRun` intends.
 */
export function v1RunId(
  suite: string,
  commit: string,
  epoch: number | null,
  entry: unknown,
): string {
  if (epoch !== null) return makeRunId(suite, commit, epoch);
  const digest = createHash('sha256').update(canonical(entry)).digest('hex');
  return `${makeRunId(suite, commit, 0)}-${digest.slice(0, 12)}`;
}

/** JSON with object keys sorted at every depth, so key order cannot matter. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}
