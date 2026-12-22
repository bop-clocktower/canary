/**
 * The local run-history store (`history-v2.jsonl`, written by
 * `canary history record`). Only the local NDJSON store is read: the remote
 * store needs its database URL, a secret, and the report path is Tier-0
 * (criterion 15; Decision 6 of the P2 plan). The tier-0 test fails any
 * module in the report closure that names that variable, comments included.
 */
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
          },
        ]
      : [],
  );

export function readHistory(
  path: string,
  named: boolean,
): { source: SourceRead; rows: ResultRow[] } {
  try {
    const rows = new NdjsonHistoryStore(path).readAll().flatMap(rowsOf);
    const source: SourceRead = {
      path,
      kind: 'history',
      named,
      rows: rows.length,
      unjoinable: 0,
      undated: undatedOf(rows),
      error: null,
    };
    return { source, rows };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { source: failedSource(path, 'history', named, why), rows: [] };
  }
}
