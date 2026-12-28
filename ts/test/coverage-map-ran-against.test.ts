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
import { fromRunResults } from '../src/coverage-map/results/rows.js';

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
