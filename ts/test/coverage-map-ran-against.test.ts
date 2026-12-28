/**
 * What a result ran against, from its source to the coverage map (ADR 0057).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRuns } from '../src/coverage-map/inputs/runs.js';
import { readHistory } from '../src/coverage-map/results/history.js';
import { readReportFile } from '../src/coverage-map/results/reports.js';
import {
  labelCounts,
  passedLive,
} from '../src/coverage-map/grading/ran-against.js';
import { checkLabels } from '../src/coverage-map/results/mock-check.js';
import {
  fromRunResults,
  type ResultRow,
} from '../src/coverage-map/results/rows.js';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cm-ran-against-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, value: unknown): string {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify(value));
  return p;
}

const AT = '2026-12-20T10:00:00Z';
const OWN = [{ ran_against: 'live' }, {}, { ran_against: null }];
const labelsOf = (rows: readonly { ranAgainst?: string; badLabel?: true }[]) =>
  rows.map(({ ranAgainst, badLabel }) => ranAgainst ?? badLabel ?? 'unsaid');

describe('reading the label', () => {
  const history = (run: object) =>
    readHistory(
      write('h.jsonl', {
        schema_version: 3,
        run_id: 'r',
        suite: 's',
        timestamp: AT,
        ...run,
        tests: OWN.map((own, i) => ({
          test_name: `t${i}`,
          test_file: `e2e/${i}.spec.ts`,
          status: 'passed',
          ...own,
        })),
      }),
      true,
    ).rows;

  const runFile = (run: object) => {
    write('run.json', {
      contract: 'canary.run/1',
      run: { started_at: AT, ...run },
      results: OWN.map((own, i) => ({
        title: `t${i}`,
        file: `e2e/${i}.spec.ts`,
        status: 'passed',
        ...own,
      })),
    });
    return fromRunResults(readRuns(dir, ['run.json']).results);
  };

  it.each([
    ['history', history],
    ['a canary.run/1 file', runFile],
  ])('takes the weaker of the run and the test: %s', (_name, read) => {
    expect(labelsOf(read({ ran_against: 'mocked' }))).toEqual([
      'mocked',
      'mocked',
      true,
    ]);
  });

  it.each([
    ['history', history],
    ['a canary.run/1 file', runFile],
  ])('leaves both fields off when nobody said: %s', (_name, read) => {
    const unsaid = read({})[1]!;
    expect(Object.keys(unsaid).sort()).toEqual(['at', 'file', 'outcome']);
  });

  it('reads a Playwright annotation from a report file', () => {
    write('a.spec.ts', ''); // keyed by its real path, so it must exist
    const path = write('pw.json', {
      config: { rootDir: dir },
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [
            {
              title: 'pays',
              file: 'a.spec.ts',
              tests: [
                {
                  status: 'expected',
                  annotations: [{ type: 'ran-against', description: 'live' }],
                  results: [{ status: 'passed', duration: 5 }],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(labelsOf(readReportFile(path, dir).rows)).toEqual(['live']);
  });
});

const SPEC = 'e2e/pay.spec.ts';
const live = (over: Partial<ResultRow> = {}): ResultRow => ({
  file: SPEC,
  outcome: 'pass',
  at: AT,
  ranAgainst: 'live',
  ...over,
});

describe('checkLabels: a live label must survive its own test file', () => {
  const MOCKED =
    "test('pays', async () => {\n  await route.fulfill({});\n});\n";
  const reader = (source: string | null) => {
    const asked: string[] = [];
    const read = (rel: string): string | null => {
      asked.push(rel);
      return source;
    };
    return { asked, read };
  };

  it('disputes a live row whose file has a mock, once per file', () => {
    const { asked, read } = reader(MOCKED);
    const r = checkLabels([live(), live({ outcome: 'fail' })], read);
    expect(r.rows.map((x) => x.disputed)).toEqual([true, true]);
    expect(r.labels.disputes).toEqual([
      { file: SPEC, line: 2, pattern: 'route.fulfill' },
    ]);
    expect(asked).toEqual([SPEC]);
  });

  it('keeps a live row whose file only blocks a request', () => {
    const r = checkLabels([live()], reader('await route.abort();').read);
    expect(r.rows).toEqual([live()]);
    expect(r.labels.disputes).toEqual([]);
  });

  it('drops the label when the file cannot be read, and names the file', () => {
    const r = checkLabels([live()], reader(null).read);
    expect(r.rows).toEqual([{ file: SPEC, outcome: 'pass', at: AT }]);
    expect(r.labels.unreadable).toEqual([SPEC]);
  });

  it('never reads the file of a row that is not live', () => {
    const { asked, read } = reader(MOCKED);
    const rows = [live({ ranAgainst: 'mocked' })];
    expect(checkLabels(rows, read).rows).toEqual(rows);
    expect(asked).toEqual([]);
  });

  it('keeps a live row in a language it has no patterns for, and says so', () => {
    const rows = [live({ file: 'src/test/java/ATest.java' })];
    const r = checkLabels(rows, reader(MOCKED).read);
    expect(r.rows).toEqual(rows);
    expect(r.labels.unchecked).toEqual(['src/test/java/ATest.java']);
  });

  it('counts a bad label as labelled, and a missing one as nothing', () => {
    const plain: ResultRow = { file: SPEC, outcome: 'pass', at: AT };
    const none = checkLabels([plain], reader(MOCKED).read);
    expect([none.rows, none.labels.labelled]).toEqual([[plain], 0]);
    const bad = checkLabels([{ ...plain, badLabel: true }], reader(null).read);
    expect([bad.labels.labelled, bad.labels.invalid]).toEqual([1, [SPEC]]);
  });
});

describe('what a file passed against', () => {
  const day = (d: number): string => `2026-12-${d}T10:00:00Z`;
  const window = {
    cutoffMs: Date.parse('2026-12-08T00:00:00Z'),
    nowMs: Date.parse('2026-12-22T00:00:00Z'),
  };
  const on = (rows: ResultRow[]) => new Map([[SPEC, rows]]);

  it.each<[string, ResultRow[], boolean]>([
    ['a live pass', [live()], true],
    [
      'a newer mocked failure',
      [live(), live({ at: day(21), ranAgainst: 'mocked', outcome: 'fail' })],
      true,
    ],
    [
      'a newer live failure',
      [live(), live({ at: day(21), outcome: 'fail' })],
      false,
    ],
    [
      'a live failure at the same time',
      [live(), live({ outcome: 'fail' })],
      false,
    ],
    [
      'a newer live skip',
      [live(), live({ at: day(21), outcome: 'skipped' })],
      true,
    ],
    [
      'a pass before the window',
      [live({ at: day(10).replace('-10T', '-01T') })],
      false,
    ],
    ['a pass with no date', [live({ at: null })], false],
    ['a pass dated after now', [live({ at: day(25) })], false],
    ['a disputed pass', [live({ disputed: true })], false],
    ['a mocked pass', [live({ ranAgainst: 'mocked' })], false],
    ['a fake-backend pass', [live({ ranAgainst: 'fake-backend' })], false],
    ['an unlabelled pass', [{ file: SPEC, outcome: 'pass', at: AT }], false],
  ])('passed live: %s', (_name, rows, want) => {
    expect(passedLive([SPEC], on(rows), window)).toBe(want);
  });

  it('counts a file once under each label its results in the window have', () => {
    const rows = [
      live(),
      live({ at: day(19) }),
      live({ ranAgainst: 'mocked' }),
      live({ ranAgainst: 'fake-backend', outcome: 'skipped' }),
      { file: SPEC, outcome: 'pass' as const, at: '2026-11-01T10:00:00Z' },
    ];
    expect(labelCounts([SPEC], on(rows), window)).toEqual({
      live: 1,
      disputed: 0,
      'fake-backend': 0,
      mocked: 1,
      unknown: 0,
    });
  });
});
