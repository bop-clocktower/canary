/**
 * Every result for one report, with each `live` label checked against its
 * test file (ADR 0057): what grading reads. Paths are resolved here, so the
 * collector below only sees absolute ones.
 */
import { resolve } from 'node:path';

import { DEFAULT_HISTORY, collectResults } from './collect.js';
import { checkLabels } from './mock-check.js';

type Collect = Parameters<typeof collectResults>[0];

interface CheckedOptions extends Pick<Collect, 'root' | 'runs' | 'cwd'> {
  /** Report files, as named: relative to the root, or absolute. */
  results: readonly string[];
  /** The store --history named, or undefined for the default one. */
  history: string | undefined;
  /** The root under the git top-level: `apps/web/`, or ''. */
  prefix: string;
  read: Parameters<typeof checkLabels>[1];
}

export function checkedResults(o: CheckedOptions) {
  const { rows, ...collected } = collectResults({
    root: o.root,
    results: o.results.map((p) => resolve(o.root, p)),
    history: {
      path: resolve(o.root, o.history ?? DEFAULT_HISTORY),
      named: o.history !== undefined,
      prefix: o.prefix,
    },
    runs: o.runs,
    cwd: o.cwd,
  });
  const checked = checkLabels(rows, o.read);
  return {
    results: { ...collected, rows: checked.rows },
    labels: checked.labels,
  };
}
