/**
 * Check each `live` claim against its own test file (ADR 0057). Canary only
 * lowers a label: a mock in the file disputes it, and a file that cannot be
 * read leaves it unknown. Imports are not followed.
 */
import { canFindMocks, findMock } from '../../core/mock-patterns.js';
import type { ResultRow } from './rows.js';

export interface LabelCheck {
  /** Rows that carried any label, valid or not, before the check. */
  labelled: number;
  /** One per file: its first mock. */
  disputes: { file: string; line: number; pattern: string }[];
  /** Files of live rows that could not be read: those rows are unknown. */
  unreadable: string[];
  /** Files of live rows in a language with no mock patterns: still live. */
  unchecked: string[];
  /** Files with a row whose label was not one of the three. */
  invalid: string[];
}

type Read = (rel: string) => string | null;
type Verdict = 'live' | 'disputed' | 'unknown';

const filesOf = (rows: readonly ResultRow[]): string[] =>
  [...new Set(rows.map((r) => r.file))].sort();

export function checkLabels<R extends ResultRow>(
  rows: readonly R[],
  read: Read,
): { rows: R[]; labels: LabelCheck } {
  const bad = rows.filter((r) => r.badLabel);
  const labels: LabelCheck = {
    labelled: rows.filter((r) => r.ranAgainst).length + bad.length,
    disputes: [],
    unreadable: [],
    unchecked: [],
    invalid: filesOf(bad),
  };
  const live = filesOf(rows.filter((r) => r.ranAgainst === 'live'));
  const verdicts = new Map(live.map((f) => [f, checkFile(f, read, labels)]));
  return { rows: rows.map((r) => lowered(r, verdicts)), labels };
}

function checkFile(file: string, read: Read, out: LabelCheck): Verdict {
  if (!canFindMocks(file)) {
    out.unchecked.push(file);
    return 'live';
  }
  const source = read(file);
  if (source === null) {
    out.unreadable.push(file);
    return 'unknown';
  }
  const mock = findMock(source, file);
  if (mock === null) return 'live';
  out.disputes.push({ file, ...mock });
  return 'disputed';
}

function lowered<R extends ResultRow>(
  r: R,
  verdicts: ReadonlyMap<string, Verdict>,
): R {
  if (r.ranAgainst !== 'live') return r;
  const verdict = verdicts.get(r.file);
  if (verdict === 'disputed') return { ...r, disputed: true };
  if (verdict !== 'unknown') return r;
  const unknown = { ...r };
  delete unknown.ranAgainst;
  return unknown;
}
