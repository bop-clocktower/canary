/**
 * The local run-history store (`history-v2.jsonl`, written by
 * `canary history record`). Only the local NDJSON store is read: the remote
 * store needs its database URL, a secret, and the report path is Tier-0
 * (criterion 15; Decision 6 of the P2 plan). The tier-0 test fails any
 * module in the report closure that names that variable, comments included.
 */
import { labelOf } from '../../core/ran-against.js';
import { NdjsonHistoryStore } from '../../history/ndjson-store.js';
import {
  failedSource,
  outcomeOf,
  undatedOf,
  type ResultRow,
  type SourceRead,
} from './rows.js';

type Run = ReturnType<NdjsonHistoryStore['readAll']>[number];

/** A run's tests that name their file; a legacy undated run dates them null. */
const rowsOf = (run: Run): ResultRow[] =>
  (run.tests ?? []).flatMap((t) =>
    t.test_file
      ? [
          {
            file: t.test_file,
            outcome: outcomeOf(t.status),
            at: run.timestamp ?? null,
            ...labelOf(run.ran_against, t.ran_against),
          },
        ]
      : [],
  );

/**
 * `record` keys rows from the git top-level; the tree is keyed from the
 * root. `prefix` (the root under the top-level, `git rev-parse
 * --show-prefix`, e.g. `apps/web/`) rebases them. A row outside the root
 * joins nothing and is counted unjoinable, so a top-level `src/a.test.ts`
 * never credits the root's own `src/a.test.ts`.
 */
export function readHistory(
  path: string,
  named: boolean,
  prefix = '',
): { source: SourceRead; rows: ResultRow[] } {
  try {
    const all = new NdjsonHistoryStore(path).readAll().flatMap(rowsOf);
    const rows = all
      .filter((r) => r.file.startsWith(prefix))
      .map((r) => ({ ...r, file: r.file.slice(prefix.length) }));
    const source: SourceRead = {
      path,
      kind: 'history',
      named,
      rows: all.length,
      unjoinable: all.length - rows.length,
      undated: undatedOf(all),
      error: null,
    };
    return { source, rows };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { source: failedSource(path, 'history', named, why), rows: [] };
  }
}
