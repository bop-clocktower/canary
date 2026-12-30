/**
 * One results file as rows: `canary.run/1`, or a JUnit report through the
 * history reader, which already folds retries in one report into one row.
 */
import { labelOf } from '../core/ran-against.js';
import {
  isJunitReport,
  readJunitReport,
} from '../history/formats/junit-report.js';
import { readReport, ReportReadError } from '../history/formats/report-file.js';
import { isObj, type Obj, type Shard, type TestRow } from './types.js';

/** The JUnit reader wants a run to file rows under; only its rows are used. */
const NO_RUN = { suite: '', repo: '', branch: '', commitSha: '', nowMs: 0 };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Many reports put the file in `classname` and leave `file` out. */
function junitRow(name: string, file: string, ms: number): TestRow {
  const cut = file === '' ? name.indexOf('::') : -1;
  return {
    file: cut < 0 ? file : name.slice(0, cut),
    title: cut < 0 ? name : name.slice(cut + 2),
    browser: null,
    label: 'unknown',
    ms,
    shard: null,
  };
}

const junitRows = (xml: unknown): TestRow[] =>
  readJunitReport(xml, NO_RUN)
    .results.filter((r) => r.status !== 'skipped')
    .map((r) => junitRow(r.test_name, r.test_file ?? '', r.duration_ms ?? 0));

function shardOf(run: Obj): Shard | null {
  const s = run.shard;
  if (!isObj(s) || typeof s.index !== 'number') return null;
  return { split: `${str(run.suite)}/${String(s.total)}`, index: s.index };
}

/** Canary's reporter writes the Playwright project as a `project:` tag. */
function browserOf(tags: unknown): string | null {
  const tag = (Array.isArray(tags) ? tags : [])
    .map(str)
    .find((t) => t.startsWith('project:'));
  return tag === undefined ? null : tag.slice('project:'.length);
}

const runRow = (r: Obj, run: Obj): TestRow => ({
  file: str(r.file),
  title: str(r.title),
  browser: browserOf(r.tags),
  label: labelOf(run.ran_against, r.ran_against).ranAgainst ?? 'unknown',
  ms: typeof r.duration_ms === 'number' ? r.duration_ms : 0,
  shard: shardOf(run),
});

function rowsIn(raw: unknown): TestRow[] | string {
  if (isJunitReport(raw)) return junitRows(raw);
  if (!isObj(raw) || raw.contract !== 'canary.run/1')
    return 'not a results file';
  if (!Array.isArray(raw.results)) return 'carries no list of tests';
  const run = isObj(raw.run) ? raw.run : {};
  return raw.results
    .filter(isObj)
    .filter((r) => r.status !== 'skipped')
    .map((r) => runRow(r, run));
}

/** The tests that ran, or why the file says nothing about tests. */
export function readResults(path: string): TestRow[] | string {
  try {
    return rowsIn(readReport(path));
  } catch (e) {
    if (!(e instanceof ReportReadError)) throw e;
    return 'could not be read';
  }
}
