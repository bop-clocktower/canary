import { describe, expect, it } from 'vitest';

import {
  cutoffOf,
  gradeCell,
  staticOf,
  tally,
} from '../src/coverage-map/grading/cell.js';
import type { CellInput, Tally } from '../src/coverage-map/grading/types.js';
import type { ResultRow } from '../src/coverage-map/results/rows.js';

const NOW = Date.parse('2026-12-22T00:00:00Z');
const CUT = cutoffOf(NOW, 14);
const AT = '2026-12-20T10:00:00Z';
const row = (
  file: string,
  outcome: ResultRow['outcome'],
  at: string | null = AT,
): ResultRow => ({
  file,
  outcome,
  at,
});
const rowsOf = (rows: ResultRow[]) => {
  const m = new Map<string, ResultRow[]>();
  for (const r of rows) m.set(r.file, [...(m.get(r.file) ?? []), r]);
  return m;
};

describe('tally (counts are test files)', () => {
  it('counts fresh, failing on the newest run, ran and skipped-only', () => {
    const rows = rowsOf([
      row('a', 'pass'),
      row('b', 'pass', '2026-12-01T00:00:00Z'),
      row('b', 'fail'),
      row('c', 'fail', '2026-11-01T00:00:00Z'),
      row('d', 'skipped'),
    ]);
    expect(tally(['a', 'b', 'c', 'd', 'e'], rows, CUT, NOW)).toEqual<Tally>({
      tests: 5,
      fresh: 2,
      failing: 1,
      blocked: 0,
      ran: 3,
      skippedOnly: 1,
      lastRun: Date.parse(AT),
    });
  });

  it('reads a file as failing when any row of its newest run failed', () => {
    const rows = rowsOf([row('a', 'pass'), row('a', 'fail')]);
    expect(tally(['a'], rows, CUT, NOW).failing).toBe(1);
  });

  it('never counts an undated result as fresh', () => {
    const t = tally(['a'], rowsOf([row('a', 'pass', null)]), CUT, NOW);
    expect([t.ran, t.fresh, t.lastRun]).toEqual([1, 0, null]);
  });

  it('ignores a result dated after now (a --now in the past)', () => {
    const later = rowsOf([
      row('a', 'pass', '2026-12-25T00:00:00Z'),
      row('b', 'fail', '2026-12-25T00:00:00Z'),
      row('b', 'pass'),
    ]);
    const t = tally(['a', 'b'], later, CUT, NOW);
    expect([t.ran, t.fresh, t.failing, t.lastRun]).toEqual([
      1,
      1,
      0,
      Date.parse(AT),
    ]);
  });
});

const T0: Tally = {
  tests: 0,
  fresh: 0,
  failing: 0,
  blocked: 0,
  ran: 0,
  skippedOnly: 0,
  lastRun: null,
};
const input = (
  over: Partial<CellInput> = {},
  t: Partial<Tally> = {},
): CellInput => ({
  depth: 'unit',
  ui: true,
  excluded: false,
  tally: { ...T0, ...t },
  staticLevel: 'files',
  staticSource: null,
  waiver: null,
  unreadable: [],
  ...over,
});
const WAIVER = {
  journey: 'j',
  depth: 'ui_e2e' as const,
  reason: 'SSO broker not in test',
  issue: 'https://github.com/acme/app/issues/123',
};
const DEC_1 = Date.parse('2026-12-01T09:00:00Z');

describe('gradeCell (wildcat D3)', () => {
  it.each([
    [
      'excluded',
      input({ excluded: true }, { tests: 1, fresh: 1 }),
      { state: 'excluded' },
    ],
    ['na', input({ depth: 'ui_e2e', ui: false }), { state: 'na' }],
    [
      'covered',
      input({}, { tests: 2, fresh: 1, ran: 2 }),
      { state: 'covered', fresh: 1 },
    ],
    [
      'covered + failure (C5)',
      input({}, { tests: 1, fresh: 1, failing: 1, ran: 1 }),
      { state: 'covered', marker: 'failure', failing: 1 },
    ],
    [
      'covered + slo-breach for perf',
      input({ depth: 'perf' }, { tests: 1, fresh: 1, failing: 1, ran: 1 }),
      { state: 'covered', marker: 'slo-breach' },
    ],
    [
      'waived (C2)',
      input({ depth: 'ui_e2e', waiver: WAIVER }),
      {
        state: 'waived',
        waiver: { reason: WAIVER.reason, issue: WAIVER.issue },
      },
    ],
    [
      'manual without an adapter (C15)',
      input({ depth: 'manual' }, { tests: 2, fresh: 2, ran: 2 }),
      { state: 'unknown', source: 'no catalog adapter', tests: 2 },
    ],
    [
      'manual waived',
      input({ depth: 'manual', waiver: { ...WAIVER, depth: 'manual' } }),
      { state: 'waived' },
    ],
    [
      'unknown: a source could not be read (C6)',
      input(
        {
          unreadable: [
            {
              path: '/ci/vitest.json',
              kind: 'report',
              named: true,
              rows: 0,
              unjoinable: 0,
              undated: 0,
              error: 'not found',
            },
          ],
        },
        { tests: 1, ran: 1, lastRun: DEC_1 },
      ),
      {
        state: 'unknown',
        source: 'results not read: /ci/vitest.json (not found)',
      },
    ],
    [
      'stale (C6)',
      input({}, { tests: 1, ran: 1, lastRun: DEC_1 }),
      { state: 'stale', lastRun: '2026-12-01' },
    ],
    [
      'skipped (C5)',
      input({}, { tests: 1, skippedOnly: 1 }),
      { state: 'skipped' },
    ],
    [
      'unknown: test files, no result read',
      input({}, { tests: 3 }),
      { state: 'unknown', source: 'no result read for its 3 test file(s)' },
    ],
    ['gap', input({ staticLevel: 'none' }), { state: 'gap', static: 'none' }],
  ] as const)('%s', (_, c, want) => {
    expect(gradeCell(c)).toMatchObject(want);
  });

  it('keeps naming an unreadable source on a waived cell with test files (C6)', () => {
    const unreadable = [
      {
        path: 'ci/vitest.json',
        kind: 'report' as const,
        named: true,
        rows: 0,
        unjoinable: 0,
        undated: 0,
        error: 'not found',
      },
    ];
    const waived = { depth: 'ui_e2e' as const, waiver: WAIVER, unreadable };
    expect(gradeCell(input(waived, { tests: 1 }))).toMatchObject({
      state: 'waived',
      waiver: { reason: WAIVER.reason, issue: WAIVER.issue },
      source: 'results not read: ci/vitest.json (not found)',
    });
    expect(gradeCell(input(waived))).not.toHaveProperty('source');
    expect(
      gradeCell(input({ depth: 'ui_e2e', waiver: WAIVER }, { tests: 1 })),
    ).not.toHaveProperty('source');
  });

  it('puts no marker on a cell with no failure', () => {
    expect(
      gradeCell(input({}, { tests: 1, fresh: 1, ran: 1 })),
    ).not.toHaveProperty('marker');
  });

  it('carries tests, fresh, failing and blocked on every cell (C5)', () => {
    for (const c of [
      input({ excluded: true }),
      input({ depth: 'a11y', ui: false }),
      input(),
    ])
      expect(Object.keys(gradeCell(c))).toEqual(
        expect.arrayContaining(['tests', 'fresh', 'failing', 'blocked']),
      );
  });
});

describe('staticOf (wired, D5)', () => {
  const wired = new Map([['a.test.ts', 'ci.yml#unit']]);
  const gitlab = [{ file: '.gitlab-ci.yml', reason: 'another CI system' }];

  it.each([
    [[], 'unit', [], { level: 'none', source: null }],
    [
      ['a.test.ts', 'b.test.ts'],
      'unit',
      [],
      { level: 'wired', source: 'ci.yml#unit' },
    ],
    [['b.test.ts'], 'unit', [], { level: 'files', source: null }],
    [
      ['b.test.ts'],
      'unit',
      gitlab,
      { level: 'unknown', source: 'CI not read: .gitlab-ci.yml' },
    ],
    [['b.test.ts'], 'manual', gitlab, { level: 'files', source: null }],
  ] as const)('%j at %s', (files, depth, unreadable, want) => {
    expect(staticOf(files, depth, wired, unreadable)).toEqual(want);
  });
});
