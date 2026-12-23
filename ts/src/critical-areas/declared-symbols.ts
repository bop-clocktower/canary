/** The `symbols` a person declared in an existing map, kept through a rewrite. */
import { existsSync } from 'node:fs';

import { readRegularFile } from './regular-file.js';

/**
 * Katana's contract rejects these, and the engine cannot import a skill, so
 * this mirrors normSymbol and MIN_DECLARED_SYMBOL = 3 in
 * agents/skills/lib/contracts/critical-areas.mjs. Keep the two in step.
 */
const MIN_SYMBOL_CHARS = 3;

/**
 * The existing file's rows, or null when it is unreadable, malformed (D17), or
 * not a regular file: a tracked link to `/dev/zero` hung the scan (#1575).
 */
function existingRows(
  out: string,
): { path?: unknown; symbols?: unknown }[] | null {
  try {
    const text = readRegularFile(out);
    if (text === null) return null;
    const data = JSON.parse(text) as { areas?: unknown };
    return Array.isArray(data?.areas) ? data.areas : null;
  } catch {
    return null;
  }
}

const isSymbol = (s: unknown): boolean =>
  typeof s === 'string' &&
  s.toLowerCase().replace(/[^a-z0-9]/g, '').length >= MIN_SYMBOL_CHARS;

const isSymbolList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every(isSymbol);

function readDeclaredSymbols(out: string) {
  const declared = new Map<string, string[]>();
  const rejected: string[] = [];
  const rows = existingRows(out);
  for (const row of rows ?? []) {
    if (typeof row?.path !== 'string' || row.symbols === undefined) continue;
    if (isSymbolList(row.symbols)) declared.set(row.path, row.symbols);
    else rejected.push(row.path);
  }
  // No file at all is the first run, and loses nothing.
  const unread = rows === null && existsSync(out);
  return { declared, rejected, unread };
}

/**
 * A person chose these (D13); only a path not tracked in HEAD loses them.
 * `lost` is every other outcome, so the caller can say what was not carried.
 */
export function keepSymbols(out: string, trackedPaths: string[]) {
  const tracked = new Set(trackedPaths);
  const { declared, rejected, unread } = readDeclaredSymbols(out);
  const rows = [...declared];
  return {
    kept: new Map(rows.filter(([path]) => tracked.has(path))),
    lost: [
      {
        why: 'an existing map that could not be read, if it declared any',
        paths: unread ? [out] : [],
      },
      {
        why: 'paths that are not a tracked file in HEAD',
        paths: rows.map(([path]) => path).filter((p) => !tracked.has(p)),
      },
      {
        why: 'paths whose list katana rejects (empty, not strings, or a name under 3 letters or digits)',
        paths: rejected,
      },
    ],
  };
}
