/**
 * Every result source for one report (wildcat P2): `--runs` rows, `--results`
 * report files and a history store. A named source that cannot be read is
 * kept with its error, so the cells it might have graded read `unknown` and
 * name it (criterion 6). The default store being absent is not an error:
 * most repos have none.
 */
import { existsSync, statSync } from 'node:fs';

import { readHistory } from './history.js';
import { readReportFile } from './reports.js';
import {
  failedSource,
  fromRunResults,
  type ResultRow,
  type Results,
  type SourceRead,
} from './rows.js';

/** Where `canary history record` writes, relative to the root. */
export const DEFAULT_HISTORY = 'test-results/reports/history-v2.jsonl';

interface CollectOptions {
  root: string;
  /** Report files, absolute. */
  results: readonly string[];
  /** The store to read, absolute, and whether --history named it. */
  history: { path: string; named: boolean };
  /** Results already read from the `--runs` files. */
  runs: Parameters<typeof fromRunResults>[0];
}

interface Read {
  source: SourceRead;
  rows: ResultRow[];
}

export function collectResults(opts: CollectOptions): Results {
  const reads = opts.results.map((p) => reportAt(p, opts.root));
  const history = historyAt(opts.history);
  const all = history === null ? reads : [...reads, history];
  return {
    rows: [...fromRunResults(opts.runs), ...all.flatMap((r) => r.rows)],
    sources: all.map((r) => r.source),
    fromRuns: opts.runs.length,
    defaultHistory: defaultState(opts.history.named, history),
  };
}

const defaultState = (
  named: boolean,
  history: Read | null,
): Results['defaultHistory'] =>
  named ? 'replaced' : history === null ? 'absent' : 'read';

function reportAt(path: string, root: string): Read {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined)
    return {
      source: failedSource(path, 'report', true, 'not found'),
      rows: [],
    };
  return readReportFile(path, root, stat.mtimeMs);
}

function historyAt(h: CollectOptions['history']): Read | null {
  if (existsSync(h.path)) return readHistory(h.path, h.named);
  if (!h.named) return null;
  return {
    source: failedSource(h.path, 'history', true, 'not found'),
    rows: [],
  };
}
