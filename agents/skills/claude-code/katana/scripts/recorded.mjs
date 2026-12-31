// recorded -- which deletions the ledger already has. `canary check` fails a
// change on the rest.

import * as ledger from './ledger.mjs';

/**
 * Whether the ledger at `file` accounts for a deletion: a `removed` row for the
 * same test, or any row with a cause, which `appendEntries` adds no `removed`
 * row beside. Null when the ledger cannot be read, so that nothing is claimed.
 * @returns {((d: {file: string, name: string}) => boolean) | null}
 */
export function recordedIn(file) {
  let entries;
  try {
    ({ entries } = ledger.load(file));
  } catch {
    return null;
  }
  const key = (path, test) => JSON.stringify([path, test]);
  const known = new Set(
    entries
      .filter((r) => r.kind === 'removed' || r.cause)
      .map((r) => key(r.file, r.test)),
  );
  return (d) => known.has(key(d.file, d.name));
}
