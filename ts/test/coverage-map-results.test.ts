import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRuns } from '../src/coverage-map/inputs/runs.js';
import {
  fromRunResults,
  outcomeOf,
  type ResultRow,
} from '../src/coverage-map/results/rows.js';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cm-results-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, body: string): string {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, body);
  return p;
}

describe('result rows (wildcat D3)', () => {
  it.each([
    ['passed', 'pass'],
    ['flaky', 'pass'],
    ['failed', 'fail'],
    ['timed_out', 'fail'],
    ['interrupted', 'fail'],
    ['blocked', 'blocked'],
    ['skipped', 'skipped'],
    ['pending', 'skipped'],
    ['constructor', 'skipped'],
    [undefined, 'skipped'],
  ] as const)('status %s reads %s', (status, outcome) => {
    expect(outcomeOf(status)).toBe(outcome);
  });

  it('carries a --runs result status and its run start (P2)', () => {
    write(
      's.json',
      JSON.stringify({
        contract: 'canary.run/1',
        run: { started_at: '2026-12-20T10:00:00Z' },
        results: [
          { title: 'a', file: 'e2e/a.spec.ts', status: 'failed' },
          { title: 'b', file: 'e2e/b.spec.ts' },
        ],
      }),
    );
    const { results } = readRuns(dir, ['s.json']);
    expect(results[0]).toEqual({
      file: 'e2e/a.spec.ts',
      title: 'a',
      features: null,
      level: null,
      status: 'failed',
      at: '2026-12-20T10:00:00Z',
    });
    expect(fromRunResults(results)).toEqual<ResultRow[]>([
      { file: 'e2e/a.spec.ts', outcome: 'fail', at: '2026-12-20T10:00:00Z' },
      {
        file: 'e2e/b.spec.ts',
        outcome: 'skipped',
        at: '2026-12-20T10:00:00Z',
      },
    ]);
  });
});
