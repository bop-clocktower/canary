/**
 * Test report files (`--results`): Vitest JSON, Playwright JSON and JUnit
 * XML, read through the history readers so `coverage-map` and
 * `canary history record` agree on what each status means. Nothing is
 * written to any store.
 */
import { labelOf } from '../../core/ran-against.js';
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
  outcomeOf,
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
const UNKNOWN = 'not a Vitest, Playwright or JUnit report';

/**
 * The readers date a report with no start time by the `nowMs` they are
 * given. This one (the earliest `Date`) is no report's real start, so a run
 * stamped with it carried no time of its own.
 */
const NO_TIME_MS = -8.64e15;
const NO_TIME = new Date(NO_TIME_MS).toISOString().replace('Z', '+00:00');

/**
 * One report. A report with no start time of its own dates its rows null,
 * never by the file's mtime: a cached report keeps a new mtime, and an
 * undated result can make a cell stale, never covered. Paths become
 * repo-relative against `root` (Playwright: its config `rootDir`); a row
 * whose path cannot is counted as unjoinable and joins no test file.
 */
export function readReportFile(
  path: string,
  root: string,
): { source: SourceRead; rows: ResultRow[] } {
  try {
    const parsed = readReport(path);
    const shape = detectReportShape(parsed);
    if (shape === 'unknown') throw new Error(UNKNOWN);
    const built = buildRunFromReport(shape, parsed, {
      ...CTX,
      nowMs: NO_TIME_MS,
    });
    const base = {
      topLevel: root,
      baseDir: shape === 'playwright' ? playwrightBaseDir(parsed) : root,
    };
    const at = built.run.timestamp === NO_TIME ? null : built.run.timestamp;
    // A row with no key joins nothing: its raw path could match a same-named file.
    const rows = built.results.flatMap((r) => {
      const file = toRepoRelative(r.test_file ?? '', base);
      if (file === null) return [];
      const label = labelOf(undefined, r.ran_against);
      return [{ file, outcome: outcomeOf(r.status), at, ...label }];
    });
    const source: SourceRead = {
      path,
      kind: 'report',
      named: true,
      rows: built.results.length,
      unjoinable: built.results.length - rows.length,
      undated: at === null ? built.results.length : 0,
      error: null,
    };
    return { source, rows };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { source: failedSource(path, 'report', true, why), rows: [] };
  }
}
