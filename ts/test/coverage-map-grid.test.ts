import { describe, expect, it } from 'vitest';

import type {
  GradedCell,
  GradedMap,
  GradedRow,
  Grading,
} from '../src/coverage-map/grading/types.js';
import { countLabels } from '../src/coverage-map/grading/ran-against.js';
import { windows } from '../src/coverage-map/inputs/waivers.js';
import { md } from '../src/core/md-code.js';
import {
  cellText,
  gradingLines,
  gridSection,
  headlineLines,
} from '../src/coverage-map/report/grid.js';
import { DEPTHS } from '../src/coverage-map/types.js';

const cell = (over: Partial<GradedCell>): GradedCell => ({
  state: 'gap',
  static: 'none',
  tests: 0,
  fresh: 0,
  failing: 0,
  blocked: 0,
  ...over,
});

describe('cellText', () => {
  it.each([
    [cell({}), 'gap'],
    [cell({ state: 'na' }), 'na'],
    [cell({ state: 'excluded' }), 'excluded'],
    [
      cell({ state: 'covered', static: 'files', tests: 1, fresh: 1 }),
      'covered (1 fresh) · files (1)',
    ],
    [
      cell({
        state: 'covered',
        marker: 'failure',
        static: 'wired',
        tests: 2,
        fresh: 1,
        failing: 1,
      }),
      'covered + failure (1 fresh, 1 failing) · wired (2)',
    ],
    [
      cell({
        state: 'stale',
        static: 'files',
        tests: 1,
        lastRun: '2026-12-01',
      }),
      'stale (last run 2026-12-01) · files (1)',
    ],
    [
      cell({ state: 'skipped', static: 'files', tests: 1 }),
      'skipped (every result skipped) · files (1)',
    ],
    [
      cell({
        state: 'waived',
        waiver: {
          reason: 'r',
          issue: 'https://github.com/acme/app/issues/123',
        },
      }),
      // The issue is repository text, so it prints neutralised (#2015).
      `waived (${md('https://github.com/acme/app/issues/123')})`,
    ],
    [
      cell({ state: 'unknown', source: 'no catalog adapter' }),
      'unknown (no catalog adapter)',
    ],
    [
      cell({
        state: 'unknown',
        source: 'CI not read: .gitlab-ci.yml',
        static: 'unknown',
        tests: 1,
      }),
      'unknown (CI not read: .gitlab-ci.yml) · unknown (1)',
    ],
  ])('%j reads %s', (c, text) => {
    expect(cellText(c)).toBe(text);
  });
});

describe('headlineLines (criterion 2, T3)', () => {
  it('prints both numbers', () => {
    expect(
      headlineLines({
        coveredEveryDepth: 0,
        coveredEveryAutomatedDepth: 1,
        passedLive: null,
        journeys: 2,
        abstained: false,
      }),
    ).toEqual([
      '**0 of 2 journeys covered at every depth** (1 of 2 at every automated depth, manual left out)',
    ]);
  });

  it('abstains over zero journeys instead of printing 0 of 0', () => {
    const lines = headlineLines({
      coveredEveryDepth: null,
      coveredEveryAutomatedDepth: null,
      passedLive: null,
      journeys: 0,
      abstained: true,
    });
    expect(lines).toEqual([
      '**Headline: abstained** (0 journeys to grade; this is not a pass). Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).',
    ]);
    expect(lines.join('')).not.toContain('0 of 0');
  });
});

describe('gradingLines (T2: every count says what it counted)', () => {
  const g: Grading = {
    now: '2026-12-22T00:00:00.000Z',
    windows: windows({ manual: 30 }),
    cellsGraded: 12,
    rowsOnPlacedFiles: 2,
    results: {
      rows: 3,
      fromRuns: 1,
      defaultHistory: 'absent',
      sources: [
        {
          path: '/ci/vitest.json',
          kind: 'report',
          named: true,
          rows: 2,
          unjoinable: 1,
          undated: 0,
          error: null,
        },
        {
          path: '/ci/junit.xml',
          kind: 'report',
          named: true,
          rows: 0,
          unjoinable: 0,
          undated: 0,
          error: 'not found',
        },
      ],
    },
    ci: {
      workflows: 2,
      jobs: 2,
      offTrigger: 1,
      unreadable: [{ file: '.gitlab-ci.yml', reason: 'another CI system' }],
      wiredFiles: 3,
    },
    ranAgainst: {
      labelled: 0,
      disputes: [],
      unreadable: [],
      unchecked: [],
      invalid: [],
      inWindow: countLabels([]),
    },
    unusedWaivers: [],
  };

  it('prints cells graded, rows, sources, CI, the window and unused waivers', () => {
    expect(gradingLines(g, 1)).toEqual([
      '- Cells graded: 12 (live journeys x applicable depths; na and excluded cells not counted)',
      '- Results read: 3 (1 from 1 --runs file(s); 2 from 2 source(s)); on placed test files: 2; unjoinable paths: 1',
      '- Result sources: 1 read, 1 unreadable: /ci/junit.xml (not found); default history store (test-results/reports/history-v2.jsonl): absent (optional)',
      '- CI (GitHub Actions): 2 workflow file(s); 2 job(s) on pull_request, push or schedule; 1 job(s) on other triggers, not counted; 1 unreadable (.gitlab-ci.yml); wired test files: 3',
      '- Window (days): unit 14, api 14, ui_e2e 14, manual 30, perf 14, a11y 14; measured back from 2026-12-22T00:00:00.000Z',
      '- Waivers on covered cells (remove them): 0',
    ]);
  });

  it('names a source that gave no timestamp: its rows are never fresh', () => {
    const [vitest, junit] = g.results.sources;
    const undated: Grading = {
      ...g,
      results: {
        ...g.results,
        sources: [{ ...vitest!, undated: 2 }, junit!],
      },
    };
    expect(gradingLines(undated, 1)[2]).toBe(
      '- Result sources: 1 read, 1 unreadable: /ci/junit.xml (not found); 1 with no timestamp, so never fresh: /ci/vitest.json (2 row(s)); default history store (test-results/reports/history-v2.jsonl): absent (optional)',
    );
  });
});

describe('gridSection on hostile repository text (#2015)', () => {
  // A pipe would split the cell, a newline would end the row and start a
  // heading, and a backtick would open a code span over the rest of the row.
  const HOSTILE = 'evil|id\n# owned `x`';
  const graded = Object.fromEntries(
    DEPTHS.map((d) => [d, cell({ state: 'unknown', source: HOSTILE })]),
  ) as GradedRow['graded'];
  graded.unit = {
    ...cell({
      state: 'waived',
      waiver: { reason: 'r', issue: HOSTILE },
    }),
    ranAgainst: countLabels([]),
  };
  const map = {
    journeys: [
      {
        id: HOSTILE,
        undeclared: false,
        ui: true,
        template: HOSTILE,
        excluded: null,
        graded,
      },
    ],
    overlaps: [{ file: HOSTILE, journeys: [HOSTILE] }],
    unrecognisedLevels: [],
    grading: { unusedWaivers: [] },
  } as unknown as GradedMap;
  const lines = gridSection(map).split('\n');
  const journeyRows = lines.filter((l) => l.startsWith('| evil'));

  it('prints the journey as one row with one cell per depth', () => {
    expect(journeyRows).toHaveLength(1);
    // Unescaped pipes: one before each cell and one closing the row.
    const pipes = journeyRows[0]!.match(/(?<!\\)\|/g) ?? [];
    expect(pipes).toHaveLength(DEPTHS.length + 2);
  });

  it('keeps every interpolation inert: the label, issue and source cells', () => {
    const shown = md(HOSTILE);
    expect(shown).not.toMatch(/(?<!\\)[|`\n]/);
    expect(journeyRows[0]).toBe(
      `| ${shown} (${shown}) | waived (${shown}) | ${DEPTHS.slice(1)
        .map(() => `unknown (${shown})`)
        .join(' | ')} |`,
    );
  });

  it('starts no line with the planted heading', () => {
    expect(lines.some((l) => l.startsWith('# owned'))).toBe(false);
    expect(lines.filter((l) => l.startsWith('Overlapping paths'))).toEqual([
      `Overlapping paths (1): ${md(HOSTILE)} (${md(HOSTILE)}). The paths of more than one journey match these files, so each counts for every one of them.`,
    ]);
  });
});
