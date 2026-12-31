/**
 * Test report files (`--results`): Vitest JSON, Playwright JSON and JUnit
 * XML, read through the history readers so `coverage-map` and
 * `canary history record` agree on what each status means. Nothing is
 * written to any store.
 */
import { readReport } from '../../history/formats/report-file.js';
import {
  playwrightBaseDir,
  toRepoRelative,
} from '../../history/keys/test-file-key.js';
import {
  buildRunFromReport,
  detectReportShape,
} from '../../history/run-recorder.js';
import {
  failedSource,
  reportRow,
  type ResultRow,
  type SourceRead,
} from './rows.js';

/** Run facts the readers require and the map never shows. */
const CTX = {
  suite: 'coverage-map',
  repo: 'local',
  branch: 'local',
  commitSha: 'local',
};
const JUNIT_ZONE =
  /<testsuites?\b[^>]*?\btimestamp\s*=\s*["'][^"']*(?:Z|[+-]\d\d:?\d\d)["']/;
const UNKNOWN = 'not a Vitest, Playwright or JUnit report';

/**
 * The readers date a report with no start time by the `nowMs` they are
 * given. This one (the earliest `Date`) is no report's real start, so a run
 * stamped with it carried no time of its own.
 */
const NO_TIME_MS = -8.64e15;
const NO_TIME = new Date(NO_TIME_MS).toISOString().replace('Z', '+00:00');

type Built = ReturnType<typeof buildRunFromReport>;

export interface OpenReport {
  shape: 'vitest' | 'playwright' | 'junit';
  /** When the run says it started, or null when it doesn't say. */
  at: string | null;
  /** False when that time names no zone, so it was read as UTC. */
  zoned: boolean;
  /** `file` is relative to the root, or null when it can't be made so. */
  results: { file: string | null; result: Built['results'][number] }[];
}

/**
 * Read one report, or throw. A report with no start time of its own is
 * undated, never dated by the file's mtime: a cached report keeps a new mtime.
 * Paths become repo-relative against `root` (Playwright: its config
 * `rootDir`). `clean` runs on failure text before the readers cut it.
 */
export function openReport(
  path: string,
  root: string,
  clean?: (text: string) => string,
): OpenReport {
  const parsed = readReport(path);
  const shape = detectReportShape(parsed);
  if (shape === 'unknown') throw new Error(UNKNOWN);
  const { run, results } = buildRunFromReport(shape, parsed, {
    ...CTX,
    nowMs: NO_TIME_MS,
    ...(clean && { clean }),
  });
  const base = {
    topLevel: root,
    baseDir: shape === 'playwright' ? playwrightBaseDir(parsed) : root,
  };
  return {
    shape,
    at: run.timestamp === NO_TIME ? null : run.timestamp,
    zoned: shape !== 'junit' || JUNIT_ZONE.test(String(parsed)),
    results: results.map((result) => ({
      file: toRepoRelative(result.test_file ?? '', base),
      result,
    })),
  };
}

/**
 * One report as rows. An undated result can make a cell stale, never covered.
 * A row whose path can't be made relative is counted as unjoinable and joins
 * no test file: its raw path could match a same-named one.
 */
export function readReportFile(
  path: string,
  root: string,
): { source: SourceRead; rows: ResultRow[] } {
  try {
    const { at, results } = openReport(path, root);
    const rows = results.flatMap(({ file, result }) =>
      file === null ? [] : [reportRow(file, result, at)],
    );
    const source: SourceRead = {
      path,
      kind: 'report',
      named: true,
      rows: results.length,
      unjoinable: results.length - rows.length,
      undated: at === null ? results.length : 0,
      error: null,
    };
    return { source, rows };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { source: failedSource(path, 'report', true, why), rows: [] };
  }
}
