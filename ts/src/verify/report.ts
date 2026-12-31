/** The report the command wrote, if this run wrote it. */
import { statSync } from 'node:fs';

import { labelOf, type RanAgainst } from '../core/ran-against.js';
import {
  openReport,
  type OpenReport,
} from '../coverage-map/results/reports.js';
import { outcomeOf, type ResultRow } from '../coverage-map/results/rows.js';
import { WHOLE, type Hide } from './secrets.js';

export interface TestRow extends ResultRow {
  name: string;
  /** It passed only on a retry. */
  retried: boolean;
  error?: string;
}

/** `loose` rows name no file in this repo. */
export type ReportRead =
  { problem: string } | { problem: null; rows: TestRow[]; loose: TestRow[] };

/** What a file looked like before the run. Null: there was none. */
export type Stamp = string | null;

/** File systems and clocks round. */
const SLACK_MS = 2000;
const NAME_MAX = 300;
const ERROR_LINES = 6;
/** A time with no zone was read as UTC, and can be this far off. */
const ZONES_MS = 14 * 3_600_000;

export function stampOf(path: string): Stamp {
  try {
    const s = statSync(path, { bigint: true });
    return [s.mtimeNs, s.ctimeNs, s.ino, s.size].join(' ');
  } catch {
    return null;
  }
}

interface Asked {
  path: string;
  /** How to name it in a message. */
  shown: string;
  root: string;
  before: Stamp;
  startedMs: number;
  ranAgainst: RanAgainst | null;
  hide: Hide;
}

export function readReport(o: Asked): ReportRead {
  const after = stampOf(o.path);
  if (after === null) return { problem: `${o.shown} was not written` };
  const old = { problem: `${o.shown} is from an earlier run` };
  const start = o.startedMs - SLACK_MS;
  if (after === o.before || statSync(o.path).mtimeMs < start) return old;
  let report: OpenReport;
  try {
    report = openReport(o.path, o.root, (text) =>
      safeLines(text, o.hide, WHOLE).join('\n'),
    );
  } catch {
    // The parser's own message can quote the file, so it is not repeated.
    return {
      problem: `${o.shown} can't be read as a Vitest, Playwright or JUnit report`,
    };
  }
  const { shape, at, zoned } = report;
  // In JUnit the time is optional. The others always write it.
  if (at === null && shape !== 'junit') {
    return { problem: `${o.shown} doesn't say when it started` };
  }
  const since = zoned ? start : start - ZONES_MS;
  if (at !== null && Date.parse(at) < since) return old;
  return { problem: null, ...rowsOf(report, o) };
}

function rowsOf(
  { at, results }: OpenReport,
  o: Asked,
): { rows: TestRow[]; loose: TestRow[] } {
  const rows = results.map(({ file, result }) =>
    toRow(file ?? '', result, at, o),
  );
  return {
    rows: rows.filter((r) => r.file !== ''),
    loose: rows.filter((r) => r.file === ''),
  };
}

function toRow(
  file: string,
  r: OpenReport['results'][number]['result'],
  at: string | null,
  { ranAgainst, hide }: Asked,
): TestRow {
  const outcome = outcomeOf(r.status);
  const error =
    outcome === 'fail' && r.error_text
      ? safeLines(r.error_text, hide).slice(0, ERROR_LINES).join('\n')
      : '';
  return {
    file,
    name: hide(withoutFile(r.test_name, file), NAME_MAX),
    outcome,
    at,
    retried: r.status === 'flaky',
    ...labelOf(ranAgainst ?? undefined, r.ran_against),
    ...(error === '' ? {} : { error }),
  };
}

/** Playwright starts each name with the file, which is already shown. */
function withoutFile(name: string, file: string): string {
  const at = name.indexOf(' > ');
  return at > 0 && file.endsWith(name.slice(0, at)) ? name.slice(at + 3) : name;
}

/** Each line that says something, made safe to print. */
export const safeLines = (said: string, hide: Hide, max = NAME_MAX): string[] =>
  said
    .split(/\r\n|\r|\n/)
    .map((line) => hide(line, max))
    .filter((line) => line !== '');
