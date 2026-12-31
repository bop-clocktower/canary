// @vitest-environment happy-dom
// The reporting standard and its panel (#1151, S13, criterion 27).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  RunRecord,
  SiteFeed,
  StandardItem,
  TestRef,
} from '../lib/contracts/records.d.mts';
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
const item = (doc: SiteFeed, name: string) =>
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
  over: { suite?: string; level?: string; collected?: TestRef[] } = {},
): RunRecord => {
  const r = runRecord({ results, suite: over.suite });
  return {
    ...r,
    run: { ...r.run, ...(over.level ? { level: over.level } : {}) },
    collected: over.collected ?? null,
  };
};
const suites = [{ scope: SCOPE, suite: 'ts-engine' }];

type Over = Partial<SiteFeed>;
/** Per item: a feed that reports it, one that half does, one that does not. */
const CASES: Record<StandardItem, { all: Over; some?: Over; none: Over }> = {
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
  it('does not count the unread-register note as a quality measure', () => {
    const doc = siteFeed({ assessments: [assessment(), unread] });
    expect(item(doc, 'measures').detail).toBe('1 of 1 assessed');
  });

  it('has exactly the contract’s items, in its order', () => {
    expect(STANDARD_ITEMS).toEqual(schema.$defs.standardItem.enum);
    expect(Object.keys(CASES)).toEqual(STANDARD_ITEMS);
  });

  it.each(STANDARD_ITEMS.map((name) => [name, CASES[name]] as const))(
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
      // A sentence, not null or a stray word.
      expect(missing.why).toMatch(/\S+ \S+ \S+/);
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

  const three = ['a', 'b', 'c'].map((suite) => ({ scope: SCOPE, suite }));

  it('counts a declared suite that never ran, and does not blame its reporter', () => {
    const doc = siteFeed({
      suites: three,
      runs: [run([result()], { suite: 'a', level: 'unit', collected: [] })],
    });
    for (const name of ['level', 'collected'])
      expect(item(doc, name)).toMatchObject({
        state: 'partly-reported',
        detail: '1 of 3 suites',
        why: '2 suites have never reported.',
      });
  });

  it('keeps the advice when a suite that did run lacks the item', () => {
    const doc = siteFeed({
      suites: three,
      runs: [
        run([result()], { suite: 'a', level: 'unit' }),
        run([result()], { suite: 'b' }),
      ],
    });
    expect(item(doc, 'level').why).toBe(
      'Add level to the reporter. 1 suite has never reported.',
    );
  });

  it('with no run at all, says that instead of how to fix a reporter', () => {
    for (const name of ['level', 'features', 'collected', 'descriptions'])
      expect(item(siteFeed({ suites: three }), name)).toMatchObject({
        state: 'not-reported',
        why: 'No suite has reported a run.',
      });
  });

  it('a run missing shards is never a full report', () => {
    const one = {
      ...run([result({ description: 'x', features: ['a'] })], {
        level: 'e2e',
        collected: [],
      }),
    };
    one.run = {
      ...one.run,
      id: 'r-s1of3',
      shard: { index: 1, total: 3 },
    } as any;
    const doc = siteFeed({ runs: [one] });
    expect(item(doc, 'descriptions')).toMatchObject({
      state: 'partly-reported',
      detail: '1 of 1 tests',
      why: '1 suite is missing parts.',
    });
    expect(item(doc, 'collected')).toMatchObject({
      state: 'not-reported',
      why: expect.stringContaining('1 suite is missing parts.'),
    });
    expect(item(doc, 'level').state).toBe('reported');
  });

  it('counts what each shard says, even beside one that carries no results', () => {
    const shard = (index: number, over: object) => {
      const r = run([result({ features: ['a'] })]);
      return {
        ...r,
        run: { ...r.run, id: `r-s${index}of2`, shard: { index, total: 2 } },
        ...over,
      };
    };
    const doc = siteFeed({
      runs: [
        shard(1, { collected: [] }),
        shard(2, { results: null, run: { ...shard(2, {}).run, level: 'e2e' } }),
      ],
    });
    expect(item(doc, 'features').detail).toBe('1 of 2 tests');
    // One shard's list is not the whole list; one shard's level is the suite's.
    expect(item(doc, 'collected').state).toBe('not-reported');
    expect(item(doc, 'level').state).toBe('reported');
  });

  it('does not mix up scopes whose parts join to the same text', () => {
    const doc = siteFeed({
      suites: [
        { scope: { id: 'org/web', env: 'ci' }, suite: 's', level: 'unit' },
      ],
      runs: [
        {
          ...run([result()], { suite: 's' }),
          scope: { id: 'org', env: 'web/ci' },
        },
      ],
    });
    expect(item(doc, 'level').detail).toBe('1 of 2 suites');
  });

  it('a ledger that was read and is empty is reported', () => {
    expect(item(siteFeed(), 'quarantine')).toMatchObject({
      state: 'reported',
      detail: '0 listed',
    });
  });

  it('does not count the quarantine marker as a quality measure', () => {
    const doc = siteFeed({ assessments: [assessment(), unread] });
    expect(item(doc, 'measures').detail).toBe('1 of 1 assessed');
  });

  it('reads a feed written before these fields existed', () => {
    const { not_applicable: _, ...old } = siteFeed({
      not_applicable: null,
    }) as any;
    expect(standardItems(old)).toHaveLength(STANDARD_ITEMS.length);
  });
});

describe('<canary-reporting>', () => {
  it('accounts for every item once, gaps first, with its state in words', () => {
    const root = mount(
      Reporting,
      projectShape('tag-driven', { now: NOW }).site,
    );
    const named = [...root.querySelectorAll('[data-item]')];
    expect(named.map((r) => r.getAttribute('data-item')).sort()).toEqual(
      [...STANDARD_ITEMS].sort(),
    );
    const gaps = [...root.querySelectorAll('li[data-item]')];
    expect(gaps.length).toBeGreaterThan(0);
    for (const li of gaps)
      expect(li.textContent).toMatch(/Not reported|Partly reported/);
    expect(root.textContent).toMatch(
      /Does not apply: .*Work is organized by campaign\./,
    );
  });

  it('shows the count, the advice, and partly reported as that', () => {
    const root = mount(Reporting, projectShape('unit-only', { now: NOW }).site);
    const text = (name: string) =>
      root.querySelector(`[data-item="${name}"]`)!.textContent;
    expect(text('features')).toMatch(
      /Partly reported.*2000 of 3000 tests.*Add a featureMap/,
    );
    expect(text('descriptions')).toMatch(/Not reported.*Add description/);
  });

  it('shows no percentage and no total', () => {
    const root = mount(Reporting, projectShape('full', { now: NOW }).site);
    expect(root.textContent).not.toMatch(/%|score|overall/i);
  });

  it('says why with zero runs', () => {
    expect(live(mount(Reporting, siteFeed()))).toContain('No runs in the feed');
  });
});
