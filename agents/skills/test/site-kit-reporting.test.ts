// @vitest-environment happy-dom
// The reporting standard and its panel (#1151, S13, criterion 27).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectShape } from '../lib/contracts/shapes/index.mjs';
import { Reporting } from '../lib/site-kit/panels/reporting.js';
import { STANDARD_ITEMS, standardItems } from '../lib/site-kit/standard.js';
import {
  DAY,
  NOW,
  SCOPE,
  assessment,
  iso,
  live,
  mount,
  registerRow,
  result,
  runRecord,
  siteFeed,
} from './site-kit-helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(
  readFileSync(path.join(HERE, '../lib/contracts/site.v1.schema.json'), 'utf8'),
);
const item = (doc: unknown, name: string) =>
  standardItems(doc).find((i) => i.item === name)!;

const unread = assessment({
  source: 'canary.katana',
  metric: 'register',
  status: 'not-assessed',
  value: null,
  unit: null,
  reason: 'no ledger',
});
const run = (
  results: ReturnType<typeof result>[] | null,
  over: { suite?: string; level?: string; collected?: unknown[] } = {},
) => {
  const r = runRecord({ results, suite: over.suite });
  return {
    ...r,
    run: { ...r.run, ...(over.level ? { level: over.level } : {}) },
    collected: over.collected ?? null,
  };
};
const suites = [{ scope: SCOPE, suite: 'ts-engine' }];

type Over = Record<string, unknown>;
/** Per item: a feed that reports it, one that half does, one that does not. */
const CASES: Record<string, { all: Over; some?: Over; none: Over }> = {
  suites: { all: { suites }, none: { suites: [] } },
  level: {
    all: { runs: [run([result()], { level: 'unit' })] },
    some: {
      runs: [
        run([result()], { level: 'unit' }),
        run([result()], { suite: 'b' }),
      ],
    },
    none: { runs: [run([result()])] },
  },
  features: {
    // `[]` is an answer: the suite said the test covers no feature.
    all: {
      runs: [run([result({ features: ['a'] }), result({ features: [] })])],
    },
    some: { runs: [run([result({ features: ['a'] }), result()])] },
    none: { runs: [run([result()])] },
  },
  collected: {
    all: { runs: [run([result()], { collected: [] })] },
    some: {
      runs: [
        run([result()], { collected: [] }),
        run([result()], { suite: 'b' }),
      ],
    },
    none: { runs: [run([result()])] },
  },
  descriptions: {
    all: { runs: [run([result({ description: 'x' })])] },
    some: { runs: [run([result({ description: 'x' }), result()])] },
    none: { runs: [run([result({ description: null })])] },
  },
  quarantine: {
    all: { register: [registerRow()] },
    none: { assessments: [unread] },
  },
  measures: {
    all: { assessments: [assessment()] },
    none: { assessments: [unread] },
  },
};

describe('standardItems (criterion 27)', () => {
  it('has exactly the contract’s items, in its order', () => {
    expect(STANDARD_ITEMS).toEqual(schema.$defs.standardItem.enum);
    expect(Object.keys(CASES)).toEqual(STANDARD_ITEMS);
  });

  it.each(Object.entries(CASES))(
    '%s: reported, partly, not reported, does not apply',
    (name, { all, some, none }) => {
      const not_applicable = [{ item: name, reason: 'Not for us.' }];
      expect(item(siteFeed(all), name)).toMatchObject({
        state: 'reported',
        why: null,
      });
      if (some)
        expect(item(siteFeed(some), name)).toMatchObject({
          state: 'partly-reported',
          detail: expect.stringMatching(/^1 of 2 (tests|suites)$/),
        });
      const missing = item(siteFeed(none), name);
      expect(missing).toMatchObject({ state: 'not-reported', detail: null });
      expect(missing.why).not.toBe('');
      expect(item(siteFeed({ ...none, not_applicable }), name)).toMatchObject({
        state: 'not-applicable',
        why: 'Not for us.',
      });
      // Data beats a declaration.
      expect(item(siteFeed({ ...all, not_applicable }), name).state).toBe(
        'reported',
      );
    },
  );

  it('uses a declared level where the run carries none', () => {
    const doc = siteFeed({
      suites: [{ ...suites[0], level: 'unit' }],
      runs: [run([result()])],
    });
    expect(item(doc, 'level').state).toBe('reported');
  });

  it('judges each suite by its latest run only', () => {
    const old = runRecord({
      id: 'old',
      finished: iso(NOW - 3 * DAY),
      results: [result({ features: ['a'] })],
    });
    const doc = siteFeed({ runs: [old, run([result()])] });
    expect(item(doc, 'features').state).toBe('not-reported');
  });

  it('counts the tests of a run carried without results as silent', () => {
    const doc = siteFeed({
      runs: [run([result({ features: ['a'] })]), run(null, { suite: 'b' })],
    });
    expect(item(doc, 'features').detail).toBe('1 of 2 tests');
  });

  it('reads a feed written before these fields existed', () => {
    const { not_applicable: _, ...old } = siteFeed({
      not_applicable: null,
    }) as any;
    expect(standardItems(old)).toHaveLength(STANDARD_ITEMS.length);
  });
});

describe('<canary-reporting>', () => {
  it('shows one row per item, with its state in words', () => {
    const root = mount(
      Reporting,
      projectShape('tag-driven', { now: NOW }).site,
    );
    const rows = [...root.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.getAttribute('data-item'))).toEqual(
      STANDARD_ITEMS,
    );
    expect(rows[2].textContent).toContain('Does not apply');
    expect(rows[2].textContent).toContain('Work is organized by campaign.');
    expect(rows[4].textContent).toContain('Not reported');
  });

  it('shows no percentage and no total', () => {
    const root = mount(Reporting, projectShape('full', { now: NOW }).site);
    expect(root.textContent).not.toMatch(/%|score|overall/i);
  });

  it('says why with zero runs', () => {
    expect(live(mount(Reporting, siteFeed()))).toContain('No runs in the feed');
  });
});
