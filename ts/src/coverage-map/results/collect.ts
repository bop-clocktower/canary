/**
 * Every result source for one report (wildcat P2): `--runs` rows, `--results`
 * report files and a history store. A named source that cannot be read is
 * kept with its error, so the cells it might have graded read `unknown` and
 * name it (criterion 6). The default store being absent is not an error:
 * most repos have none.
 */
import { existsSync } from 'node:fs';

import { readHistory } from './history.js';
import { readReportFile } from './reports.js';
import {
  failedSource,
  fromRunResults,
  shownPath,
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
  /**
   * The store to read, absolute, whether --history named it, and the root
   * under the git top-level its rows are keyed from (`apps/web/`, or '').
   */
  history: { path: string; named: boolean; prefix: string };
  /** Results already read from the `--runs` files. */
  runs: Parameters<typeof fromRunResults>[0];
  /** The working directory: a source outside the root is named from it. */
  cwd: string;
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
    sources: all.map((r) => shown(r.source, opts)),
    fromRuns: opts.runs.length,
    defaultHistory: defaultState(opts.history.named, history),
  };
}

/** The source as output names it: no absolute path, in its path or its error. */
function shown(s: SourceRead, o: CollectOptions): SourceRead {
  const path = shownPath(s.path, o.root, o.cwd);
  const error = s.error === null ? null : s.error.split(s.path).join(path);
  return { ...s, path, error };
}

const defaultState = (
  named: boolean,
  history: Read | null,
): Results['defaultHistory'] =>
  named ? 'replaced' : history === null ? 'absent' : 'read';

function reportAt(path: string, root: string): Read {
  if (!existsSync(path))
    return {
      source: failedSource(path, 'report', true, 'not found'),
      rows: [],
    };
  return readReportFile(path, root);
}

function historyAt(h: CollectOptions['history']): Read | null {
  if (existsSync(h.path)) return readHistory(h.path, h.named, h.prefix);
  if (!h.named) return null;
  return {
    source: failedSource(h.path, 'history', true, 'not found'),
    rows: [],
  };
}
