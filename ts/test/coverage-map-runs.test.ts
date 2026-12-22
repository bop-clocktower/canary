import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRuns, suiteFeatures } from '../src/coverage-map/runs.js';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cm-runs-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runFile(name: string, body: unknown): string {
  writeFileSync(join(dir, name), JSON.stringify(body));
  return name;
}

const RUN = {
  contract: 'canary.run/1',
  run: { level: 'e2e' },
  results: [
    { title: 'a', file: 'e2e/a.spec.ts', features: ['login'] },
    { title: 'b', file: 'e2e/b.spec.ts', level: 'integration' },
    { title: 'c', file: 'e2e/c.spec.ts', features: [] },
    { title: 'no file' },
  ],
};

describe('readRuns (ADR 0052 features and level)', () => {
  it('reads features and the result level, falling back to the run level', () => {
    const p = runFile('r.json', RUN);
    expect(readRuns(dir, [p])).toEqual({
      errors: [],
      results: [
        {
          file: 'e2e/a.spec.ts',
          title: 'a',
          features: ['login'],
          level: 'e2e',
        },
        {
          file: 'e2e/b.spec.ts',
          title: 'b',
          features: null,
          level: 'integration',
        },
        { file: 'e2e/c.spec.ts', title: 'c', features: [], level: 'e2e' },
      ],
    });
  });

  it('keeps "no features key" (null) apart from "features: []"', () => {
    const { results } = readRuns(dir, [runFile('r.json', RUN)]);
    expect(results.map((r) => r.features)).toEqual([['login'], null, []]);
  });

  it('names a file that is not canary.run/1', () => {
    const p = runFile('x.json', { contract: 'other' });
    expect(readRuns(dir, [p, 'missing.json']).errors).toEqual([
      'x.json: not a canary.run/1 file',
      'missing.json: not a canary.run/1 file',
    ]);
  });

  it('lists each feature once, sorted', () => {
    expect(
      suiteFeatures([
        { file: 'a', title: '', features: ['b', 'a'], level: null },
        { file: 'b', title: '', features: null, level: null },
        { file: 'c', title: '', features: ['a'], level: null },
      ]),
    ).toEqual(['a', 'b']);
  });
});
