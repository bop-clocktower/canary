import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildFromRoot } from '../src/coverage-map/build.js';
import { COVERAGE_SCHEMA, toJson } from '../src/coverage-map/report/export.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
);
const r = buildFromRoot(join(FIXTURES, 'monorepo'), {
  config: join(FIXTURES, 'monorepo-graded', 'coverage.json'),
  runs: ['runs/web-e2e.run.json'],
  nowMs: Date.parse('2026-12-22T00:00:00Z'),
});
if (r.map === null) throw new Error(r.errors.join('\n'));
const map = r.map;

interface Exported {
  schema: string;
  generatedAt: string;
  commit: string | null;
  states: string[];
  checked: number;
  abstained: boolean;
  headline: Record<string, unknown>;
  denominator: Record<string, number | null>;
  grading: { windows: Record<string, number> };
  journeys: { id: string; cells: Record<string, Record<string, unknown>> }[];
  gaps: { journey: string; depth: string; suggestion: null }[];
}
const json = toJson(map) as unknown as Exported;

describe('canary.coverage/1', () => {
  it('carries the schema, the commit, the states and the headline', () => {
    expect(json.schema).toBe(COVERAGE_SCHEMA);
    expect(COVERAGE_SCHEMA).toBe('canary.coverage/1');
    expect(json.generatedAt).toBe('2026-12-22T00:00:00.000Z');
    expect(json.commit).toMatch(/^[0-9a-f]{40,64}$/);
    expect(json.states).toEqual([
      'covered',
      'stale',
      'skipped',
      'waived',
      'na',
      'gap',
      'unknown',
      'excluded',
    ]);
    expect(json.headline).toEqual({
      coveredEveryDepth: 0,
      coveredEveryAutomatedDepth: 0,
      passedLive: null,
      journeys: 3,
      abstained: false,
    });
    expect([json.checked, json.abstained]).toEqual([6, false]);
  });

  it('gives every cell tests, fresh, failing and blocked (C5)', () => {
    const cells = json.journeys.flatMap((j) => Object.values(j.cells));
    expect(cells).toHaveLength(18);
    for (const c of cells)
      for (const k of ['tests', 'fresh', 'failing', 'blocked'])
        expect(typeof c[k], `${JSON.stringify(c)} ${k}`).toBe('number');
  });

  it('counts the cells graded and prints ungraded counts as null, never 0', () => {
    expect(json.denominator.cellsGraded).toBe(18);
    expect(json.denominator.unmappedEndpoints).toBeNull();
    expect(json.gaps).toContainEqual({
      journey: 'admin-member-lookup',
      depth: 'ui_e2e',
      suggestion: null,
    });
    expect(json.grading.windows.manual).toBe(14);
  });

  it('abstains exactly on a zero denominator', () => {
    const empty = toJson({
      ...map,
      journeys: [],
      deployables: [],
    }) as unknown as Exported;
    expect([empty.checked, empty.abstained]).toEqual([0, true]);
  });
});
