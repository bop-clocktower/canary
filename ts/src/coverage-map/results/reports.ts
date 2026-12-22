/**
 * Test report files (`--results`): Vitest JSON, Playwright JSON and JUnit
 * XML, read through the history readers so `coverage-map` and
 * `canary history record` agree on what each status means. Nothing is
 * written to any store.
 */
import { readReport } from '../../history/formats/report-file.js';
import {
  normalizeTestFiles,
  playwrightBaseDir,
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
 * One report. `mtimeMs` dates a report that carries no start time, so an
 * undated report is never fresher than the file itself. Paths become
 * repo-relative against `root` (Playwright: its config `rootDir`); a row
 * whose path cannot is counted as unjoinable and joins no test file.
 */
export function readReportFile(
  path: string,
  root: string,
  mtimeMs: number,
): { source: SourceRead; rows: ResultRow[] } {
  try {
    const parsed = readReport(path);
    const shape = detectReportShape(parsed);
    if (shape === 'unknown') throw new Error(UNKNOWN);
    const built = buildRunFromReport(shape, parsed, {
      ...CTX,
      nowMs: mtimeMs,
    });
    const baseDir = shape === 'playwright' ? playwrightBaseDir(parsed) : root;
    const keyed = normalizeTestFiles(built.results, {
      topLevel: root,
      baseDir,
    });
    const at = built.run.timestamp;
    const rows = keyed.results.map((r) => ({
      file: r.test_file,
      outcome: outcomeOf(r.status),
      at,
    }));
    const source: SourceRead = {
      path,
      kind: 'report',
      named: true,
      rows: rows.length,
      unjoinable: keyed.unjoinable,
      error: null,
    };
    return { source, rows };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { source: failedSource(path, 'report', true, why), rows: [] };
  }
}
