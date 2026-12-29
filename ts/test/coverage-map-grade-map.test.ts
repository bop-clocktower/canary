import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildFromRoot } from '../src/coverage-map/build.js';
import { gradeMap } from '../src/coverage-map/grading/grade-map.js';
import { countLabels } from '../src/coverage-map/grading/ran-against.js';
import type {
  GradeInputs,
  GradedRow,
} from '../src/coverage-map/grading/types.js';
import { windows, type Waiver } from '../src/coverage-map/inputs/waivers.js';
import type { Depth } from '../src/coverage-map/types.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
);
const FIXTURE = join(FIXTURES, 'monorepo');
const CONFIG = join(FIXTURES, 'monorepo-graded', 'coverage.json');
const AT = '2026-12-20T10:00:00Z';
const ISSUE = 'https://github.com/acme/app/issues/123';
const ZERO = { tests: 0, fresh: 0, failing: 0, blocked: 0 };

function mapOf(config?: string) {
  const r = buildFromRoot(FIXTURE, config === undefined ? {} : { config });
  if (r.map === null) throw new Error(r.errors.join('\n'));
  return r.map;
}

function inputs(over: Partial<GradeInputs> = {}): GradeInputs {
  return {
    results: {
      rows: [
        {
          file: 'console/admin/app/utils/format.test.js',
          outcome: 'pass',
          at: AT,
        },
        { file: 'apps/web/lib/points.test.ts', outcome: 'fail', at: AT },
        { file: 'apps/web/e2e/login.spec.ts', outcome: 'pass', at: AT },
      ],
      sources: [],
      fromRuns: 0,
      defaultHistory: 'absent',
    },
    labels: {
      labelled: 0,
      disputes: [],
      unreadable: [],
      unchecked: [],
      invalid: [],
    },
    wiring: {
      byFile: new Map(),
      summary: {
        workflows: 0,
        jobs: 0,
        offTrigger: 0,
        unreadable: [],
        wiredFiles: 0,
      },
    },
    waivers: [],
    windows: windows({}),
    nowMs: Date.parse('2026-12-22T00:00:00Z'),
    commit: null,
    runs: { runs: 0, results: 0 },
    ...over,
  };
}

const waive = (journey: string, depth: Depth): Waiver => ({
  journey,
  depth,
  reason: 'Not automated yet',
  issue: ISSUE,
});
const row = (rows: GradedRow[], id: string): GradedRow => {
  const j = rows.find((r) => r.id === id);
  if (j === undefined) throw new Error(`no journey ${id}`);
  return j;
};

describe('gradeMap (criterion 2)', () => {
  const g = gradeMap(mapOf(CONFIG), inputs());
  const admin = row(g.journeys, 'admin-member-lookup');
  const points = row(g.journeys, 'member-points');

  it('grades a fresh pass covered and a fresh failure covered + failure (C5)', () => {
    expect(admin.graded.unit).toEqual({
      state: 'covered',
      static: 'files',
      tests: 1,
      fresh: 1,
      failing: 0,
      blocked: 0,
      lastRun: '2026-12-20',
      ranAgainst: countLabels(['unknown']),
    });
    expect(points.graded.unit).toEqual({
      state: 'covered',
      marker: 'failure',
      static: 'files',
      tests: 1,
      fresh: 1,
      failing: 1,
      blocked: 0,
      lastRun: '2026-12-20',
      ranAgainst: countLabels(['unknown']),
    });
  });

  it('shows ui_e2e as gap and manual as unknown, never gap (C2, C15)', () => {
    expect(admin.graded.ui_e2e).toEqual({
      state: 'gap',
      static: 'none',
      ...ZERO,
      ranAgainst: countLabels([]),
    });
    expect(admin.graded.manual).toEqual({
      state: 'unknown',
      source: 'no catalog adapter',
      static: 'none',
      ...ZERO,
      ranAgainst: countLabels([]),
    });
  });

  it('reads 0 of 2 with both numbers, and counts what it graded', () => {
    expect(g.headline).toEqual({
      coveredEveryDepth: 0,
      coveredEveryAutomatedDepth: 0,
      passedLive: null,
      journeys: 2,
      abstained: false,
    });
    expect(g.grading.cellsGraded).toBe(12);
    expect(g.grading.rowsOnPlacedFiles).toBe(2);
    expect(g.grading.results.rows).toBe(3);
    expect(g.grading.now).toBe('2026-12-22T00:00:00.000Z');
  });

  it('reads 1 of 2 once every other depth of one journey is waived (C2)', () => {
    const waivers = (['api', 'ui_e2e', 'manual', 'perf', 'a11y'] as const).map(
      (d) => waive('admin-member-lookup', d),
    );
    const w = gradeMap(mapOf(CONFIG), inputs({ waivers }));
    expect(row(w.journeys, 'admin-member-lookup').graded.ui_e2e).toEqual({
      state: 'waived',
      waiver: { reason: 'Not automated yet', issue: ISSUE },
      static: 'none',
      ...ZERO,
      ranAgainst: countLabels([]),
    });
    expect(w.headline).toMatchObject({
      coveredEveryDepth: 1,
      coveredEveryAutomatedDepth: 1,
      journeys: 2,
    });
    expect(w.grading.unusedWaivers).toEqual([]);
  });

  it('lists a waiver on a covered cell as unused', () => {
    const unit = waive('admin-member-lookup', 'unit');
    expect(
      gradeMap(mapOf(CONFIG), inputs({ waivers: [unit] })).grading
        .unusedWaivers,
    ).toEqual([unit]);
  });

  it('reads stale past the window, covered inside a longer one (C6)', () => {
    const late = { nowMs: Date.parse('2027-01-10T00:00:00Z') };
    expect(
      row(gradeMap(mapOf(CONFIG), inputs(late)).journeys, 'admin-member-lookup')
        .graded.unit,
    ).toMatchObject({ state: 'stale', lastRun: '2026-12-20', fresh: 0 });
    const longer = inputs({ ...late, windows: windows({ unit: 30 }) });
    expect(
      row(gradeMap(mapOf(CONFIG), longer).journeys, 'admin-member-lookup')
        .graded.unit.state,
    ).toBe('covered');
  });

  it('abstains with no live journey instead of printing 0 of 0 (T3)', () => {
    const none = gradeMap(mapOf(), inputs());
    expect(none.headline).toEqual({
      coveredEveryDepth: null,
      coveredEveryAutomatedDepth: null,
      passedLive: null,
      journeys: 0,
      abstained: true,
    });
    expect(none.grading.cellsGraded).toBe(0);
  });
});
