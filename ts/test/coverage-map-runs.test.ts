import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRuns, suiteFeatures } from '../src/coverage-map/inputs/runs.js';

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
  ],
};

describe('readRuns (ADR 0052 features and level)', () => {
  it('reads features and the result level, falling back to the run level', () => {
    const p = runFile('r.json', RUN);
    expect(readRuns(dir, [p])).toEqual({
      errors: [],
      warnings: [],
      runs: 1,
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

  it('normalises backslash separators and a leading ./ in result files (I1)', () => {
    const p = runFile('r.json', {
      contract: 'canary.run/1',
      results: [
        { title: 'w', file: 'apps\\web\\e2e\\x.spec.ts' },
        { title: 'd', file: './apps/web/e2e/y.spec.ts' },
      ],
    });
    expect(readRuns(dir, [p]).results.map((r) => r.file)).toEqual([
      'apps/web/e2e/x.spec.ts',
      'apps/web/e2e/y.spec.ts',
    ]);
  });

  it('collapses a/../b and mid-path ./ segments in result files (N11)', () => {
    const p = runFile('r.json', {
      contract: 'canary.run/1',
      results: [
        { title: 'up', file: 'apps/web/../web/e2e/x.spec.ts' },
        { title: 'dot', file: 'apps/web/./e2e/y.spec.ts' },
        { title: 'win', file: 'apps\\api\\..\\web\\e2e\\z.spec.ts' },
      ],
    });
    const out = readRuns(dir, [p]);
    expect(out.results.map((r) => r.file)).toEqual([
      'apps/web/e2e/x.spec.ts',
      'apps/web/e2e/y.spec.ts',
      'apps/web/e2e/z.spec.ts',
    ]);
    expect(out.warnings).toEqual([]);
  });

  it('keeps a result path that escapes the root and says why it is not in the tree (N11)', () => {
    const p = runFile('r.json', {
      contract: 'canary.run/1',
      results: [
        { title: 'ok', file: 'e2e/a.spec.ts' },
        { title: 'out', file: '../acme-other/e2e/x.spec.ts' },
        { title: 'deep', file: 'e2e/../../y.spec.ts' },
      ],
    });
    const out = readRuns(dir, [p]);
    expect(out.results.map((r) => r.file)).toEqual([
      'e2e/a.spec.ts',
      '../acme-other/e2e/x.spec.ts',
      '../y.spec.ts',
    ]);
    expect(out.errors).toEqual([]);
    expect(out.warnings).toEqual([
      'r.json: 2 result file(s) escape the root (results[1] ../acme-other/e2e/x.spec.ts, results[2] ../y.spec.ts); reported as not in the tree',
    ]);
  });

  it('counts the runs and results it read (N10)', () => {
    const a = runFile('a.json', RUN);
    const b = runFile('b.json', {
      contract: 'canary.run/1',
      results: [{ title: 'd', file: 'e2e/d.spec.ts' }],
    });
    const out = readRuns(dir, [a, b]);
    expect(out.runs).toBe(2);
    expect(out.results).toHaveLength(4);
    expect(readRuns(dir, []).runs).toBe(0);
  });

  it('reports a run with results: [] as a warning, never silently accepted (N10)', () => {
    const a = runFile('a.json', RUN);
    const e = runFile('empty.json', { contract: 'canary.run/1', results: [] });
    const out = readRuns(dir, [a, e]);
    expect(out.errors).toEqual([]);
    expect(out.runs).toBe(2);
    expect(out.warnings).toEqual([
      'empty.json: results is []; the run contributed 0 results to the map',
    ]);
  });

  it('names a run whose results are null or missing, never a silent no-op (I2)', () => {
    const a = runFile('a.json', { contract: 'canary.run/1', results: null });
    const b = runFile('b.json', { contract: 'canary.run/1' });
    expect(readRuns(dir, [a, b])).toEqual({
      results: [],
      warnings: [],
      runs: 0,
      errors: [
        'a.json: results is null; a coverage map needs the results array',
        'b.json: results is missing; a coverage map needs the results array',
      ],
    });
  });

  it('counts results without a file and names the run (I2)', () => {
    const p = runFile('r.json', {
      contract: 'canary.run/1',
      results: [
        { title: 'ok', file: 'e2e/a.spec.ts' },
        { title: 'no file' },
        { title: 'empty', file: '' },
        'not an object',
      ],
    });
    const out = readRuns(dir, [p]);
    expect(out.results.map((r) => r.file)).toEqual(['e2e/a.spec.ts']);
    expect(out.errors).toEqual([
      'r.json: 3 result(s) without a file (results[1], results[2], results[3])',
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

  it('makes an absolute result path under the root relative, and warns on one outside (#1988)', () => {
    const p = runFile('abs.json', {
      contract: 'canary.run/1',
      results: [
        { title: 'in', file: join(dir, 'e2e', 'a.spec.ts') },
        { title: 'out', file: '/elsewhere/e2e/b.spec.ts' },
      ],
    });
    const out = readRuns(dir, [p]);
    expect(out.results.map((r) => r.file)).toEqual([
      'e2e/a.spec.ts',
      '/elsewhere/e2e/b.spec.ts',
    ]);
    expect(out.warnings).toEqual([
      'abs.json: 1 result file(s) escape the root (results[1] /elsewhere/e2e/b.spec.ts); reported as not in the tree',
    ]);
  });
});
