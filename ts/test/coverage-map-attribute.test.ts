import { describe, expect, it } from 'vitest';

import { placeFile, type PlaceContext } from '../src/coverage-map/attribute.js';
import { ownerOf } from '../src/coverage-map/inputs/discover.js';
import type { RunResult } from '../src/coverage-map/inputs/runs.js';
import type { Deployable, Journey } from '../src/coverage-map/types.js';

function j(id: string, over: Partial<Journey> = {}): Journey {
  return {
    id,
    name: id,
    ui: true,
    deployables: [],
    paths: [],
    sources: ['manifest'],
    template: null,
    undeclared: false,
    excluded: null,
    ...over,
  };
}

const DEPLOYABLES: Deployable[] = [
  { id: 'apps/web', kind: 'web', markers: [] },
  { id: 'console/admin', kind: 'mfe', markers: [] },
];

function ctx(journeys: Journey[], results: RunResult[] = []): PlaceContext {
  const byFile = new Map<string, RunResult[]>();
  for (const r of results)
    byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
  return {
    journeys,
    ownerOf: (f) => ownerOf(f, DEPLOYABLES)?.id ?? null,
    results: byFile,
  };
}

const UNIT = { depths: ['unit' as const], tags: [] };
const NONE = { depths: [], tags: [] };

describe('placeFile (criterion 4)', () => {
  it('is unplaced (no-journey) when nothing names a journey', () => {
    expect(placeFile('apps/web/a.test.ts', UNIT, ctx([]))).toEqual({
      file: 'apps/web/a.test.ts',
      reason: 'no-journey',
    });
  });

  it('is unplaced (no-depth) when it has a journey but no depth', () => {
    expect(
      placeFile(
        'apps/web/a.test.ts',
        NONE,
        ctx([j('login', { paths: ['apps/web/**'] })]),
      ),
    ).toEqual({
      file: 'apps/web/a.test.ts',
      reason: 'no-depth',
    });
  });

  it('treats features: [] as the suite saying "no journey"', () => {
    const r = {
      file: 'apps/web/a.test.ts',
      title: 't',
      features: [],
      level: null,
    };
    expect(
      placeFile(
        r.file,
        UNIT,
        ctx([j('login', { paths: ['apps/web/**'] })], [r]),
      ),
    ).toEqual({
      file: r.file,
      reason: 'no-journey',
    });
  });

  it('lets suite features win over paths, and a suite level win over the runner', () => {
    const r = {
      file: 'apps/web/a.test.ts',
      title: 't',
      features: ['checkout'],
      level: 'integration',
    };
    expect(
      placeFile(
        r.file,
        UNIT,
        ctx([j('login', { paths: ['apps/web/**'] })], [r]),
      ),
    ).toEqual({
      file: r.file,
      journeys: ['checkout'],
      depths: ['api'],
      tags: [],
    });
  });

  it('is unplaced (unknown-level) when the suite names a level no alias knows (S3)', () => {
    const r = {
      file: 'apps/web/a.spec.ts',
      title: 't',
      features: ['login'],
      level: 'smoke',
    };
    expect(placeFile(r.file, UNIT, ctx([j('login')], [r]))).toEqual({
      file: r.file,
      reason: 'unknown-level',
      level: 'smoke',
    });
  });

  it('places a file at its known levels and records each unknown one once (S3)', () => {
    const rs = ['smoke', 'e2e', 'System', 'smoke'].map((level) => ({
      file: 'apps/web/a.spec.ts',
      title: level,
      features: ['login'],
      level,
    }));
    expect(placeFile(rs[0]!.file, UNIT, ctx([j('login')], rs))).toEqual({
      file: 'apps/web/a.spec.ts',
      journeys: ['login'],
      depths: ['ui_e2e'],
      tags: [],
      unknownLevels: ['smoke', 'System'],
    });
  });

  it('stays unplaced (unknown-level) when every stated level is unknown (S3)', () => {
    const rs = ['smoke', 'System'].map((level) => ({
      file: 'apps/web/a.spec.ts',
      title: level,
      features: ['login'],
      level,
    }));
    expect(placeFile(rs[0]!.file, UNIT, ctx([j('login')], rs))).toEqual({
      file: 'apps/web/a.spec.ts',
      reason: 'unknown-level',
      level: 'smoke, System',
    });
  });

  it('uses journey paths, then the one journey listing the deployable', () => {
    const c = ctx([
      j('login', { paths: ['apps/web/e2e/**'] }),
      j('lookup', { deployables: ['console/admin'] }),
    ]);
    expect(placeFile('apps/web/e2e/a.spec.ts', UNIT, c)).toMatchObject({
      journeys: ['login'],
    });
    expect(placeFile('console/admin/x.test.js', UNIT, c)).toMatchObject({
      journeys: ['lookup'],
    });
  });

  it('credits overlapping journey paths to both, and marks the overlap (S1, option A)', () => {
    const c = ctx([
      j('login', { paths: ['apps/web/**'] }),
      j('profile', { paths: ['apps/web/e2e/**'] }),
    ]);
    expect(placeFile('apps/web/e2e/a.spec.ts', UNIT, c)).toEqual({
      file: 'apps/web/e2e/a.spec.ts',
      journeys: ['login', 'profile'],
      depths: ['unit'],
      tags: [],
      overlappingPaths: true,
    });
    expect(placeFile('apps/web/a.spec.ts', UNIT, c)).toEqual({
      file: 'apps/web/a.spec.ts',
      journeys: ['login'],
      depths: ['unit'],
      tags: [],
    });
  });

  it('is unplaced (ambiguous-deployable) when two journeys list its deployable', () => {
    const c = ctx([
      j('lookup', { deployables: ['console/admin'] }),
      j('adjust', { deployables: ['console/admin'] }),
    ]);
    expect(placeFile('console/admin/x.test.js', UNIT, c)).toEqual({
      file: 'console/admin/x.test.js',
      reason: 'ambiguous-deployable',
    });
  });

  it('ignores excluded journeys when matching paths and deployables', () => {
    const gone = { reason: 'r', issue: 'i' };
    const c = ctx([j('login', { paths: ['apps/web/**'], excluded: gone })]);
    expect(placeFile('apps/web/a.test.ts', UNIT, c)).toEqual({
      file: 'apps/web/a.test.ts',
      reason: 'no-journey',
    });
  });
});
