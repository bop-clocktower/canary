// @vitest-environment happy-dom
// The feature matrix, tag groups and the ten-row rule (#1151, criteria 12-15).
import { describe, expect, it } from 'vitest';
import type {
  RunRecord,
  Scope,
  TestStatus,
} from '../lib/contracts/records.d.mts';
import { FeatureMatrix } from '../lib/site-kit/panels/feature-matrix.js';
import { FlakySkipped } from '../lib/site-kit/panels/flaky-skipped.js';
import { Suites } from '../lib/site-kit/panels/suites.js';
import { TagGroups } from '../lib/site-kit/panels/tag-groups.js';
import {
  DAY,
  NOW,
  SCOPE,
  iso,
  live,
  mount,
  registerRow,
  result,
  runRecord,
  siteFeed,
} from './site-kit-helpers.js';

type Result = ReturnType<typeof result>;
const run = (
  suite: string,
  level: string | null,
  results: Result[],
  over = {},
) => {
  const r = runRecord({ suite, id: suite, results, ...over });
  return { ...r, run: { ...r.run, level } };
};
const of = (
  features: string[] | undefined,
  status: TestStatus = 'passed',
  over = {},
) => result({ ...(features ? { features } : {}), status, ...over });
/** The first table as rows of cell text. */
const grid = (root: ParentNode) =>
  [...(root.querySelector('table')?.querySelectorAll('tr') ?? [])].map((tr) =>
    [...tr.children].map((c) => c.textContent),
  );

const declared = [
  { slug: 'cart', name: 'Cart' },
  { slug: 'gift', name: 'Gift cards' },
  { slug: 'returns', name: 'Returns' },
];
const matrix = (over: object) => mount(FeatureMatrix, siteFeed(over as any));

describe('<canary-feature-matrix>', () => {
  it('counts passed / total per feature and level, worst first, unmapped last', () => {
    const root = matrix({
      features: declared,
      runs: [
        run('e2e', 'e2e', [of(['cart']), of(undefined)]),
        run('unit', 'unit', [
          of(['cart'], 'failed'),
          of(['cart'], 'flaky'),
          of(['gift']),
          of(['other']),
          of([]),
        ]),
        run('fuzz', 'fuzz', [of(['cart'], 'skipped'), of(undefined)]),
      ],
    });
    expect(grid(root)).toEqual([
      ['Feature', 'unit', 'e2e', 'fuzz', 'Levels'],
      ['Cart', '1/2 ✗', '1/1 ✓', 'not run', '2 of 3'],
      ['Returns', '—', '—', '—', '0 of 3'],
      ['Gift cards', '1/1 ✓', '—', '—', '1 of 3'],
      ['other (not declared)', '1/1 ✓', '—', '—', '1 of 3'],
      ['Unmapped', '—', '1/1 ✓', '1/1 ✓', 'not a feature'],
    ]);
    expect(root.textContent).toContain('6 of 9 tests mapped to a feature');
    expect(root.textContent).toContain('1 marked as covering no feature');
    expect(root.querySelectorAll('tbody th[scope="row"]')).toHaveLength(5);
  });

  it('takes a declared level, else Unspecified, as its own column', () => {
    const root = matrix({
      suites: [{ scope: SCOPE, suite: 'a', level: 'contract' }],
      runs: [run('a', null, [of(['x'])]), run('b', null, [of(['x'])])],
    });
    expect(grid(root)[0]).toEqual([
      'Feature',
      'contract',
      'Unspecified',
      'Levels',
    ]);
    // No declared list: nothing to be missing from.
    expect(root.textContent).not.toContain('not declared');
  });

  it("lets the run's level win over the declared one", () => {
    const root = matrix({
      suites: [{ scope: SCOPE, suite: 'a', level: 'contract' }],
      runs: [run('a', 'e2e', [of(['x'])])],
    });
    expect(grid(root)[0]).toEqual(['Feature', 'e2e', 'Levels']);
  });

  it('counts an interrupted test neither way', () => {
    const tests = [of(['x']), of(['x'], 'interrupted')];
    expect(grid(matrix({ runs: [run('a', 'unit', tests)] }))[1]).toEqual([
      'x',
      '1/1 ✓',
      '1 of 1',
    ]);
  });

  it('takes "covers no feature" as an answer, and draws no empty table', () => {
    const root = matrix({ runs: [run('a', 'unit', [of([])])] });
    expect(root.textContent).toContain('1 marked as covering no feature');
    expect(live(root)).toBe('');
    expect(root.querySelector('table')).toBeNull();
  });

  it('keeps a level called Unspecified apart from no level', () => {
    const runs = [
      run('a', 'Unspecified', [of(['x'])]),
      run('b', null, [of(['x'])]),
    ];
    expect(grid(matrix({ runs }))[1]).toEqual([
      'x',
      '1/1 ✓',
      '1/1 ✓',
      '2 of 2',
    ]);
  });

  it('scrolls wide tables in a region the keyboard can reach', () => {
    const region = matrix({
      runs: [run('a', 'unit', [of(['x'])])],
    }).querySelector('[role="region"]')!;
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.getAttribute('aria-label')).toBe('Features tested, by level');
  });

  it('sorts names as a person would: 2 before 10', () => {
    const tests = ['m-10', 'm-2'].map((f) => of([f]));
    const root = matrix({ runs: [run('a', 'unit', tests)] });
    expect(grid(root).map((r) => r[0])).toEqual(['Feature', 'm-2', 'm-10']);
  });

  it('counts a test once per feature even if it repeats the slug', () => {
    const root = matrix({ runs: [run('a', 'unit', [of(['x', 'x', 'y'])])] });
    expect(grid(root).slice(1)).toEqual([
      ['x', '1/1 ✓', '1 of 1'],
      ['y', '1/1 ✓', '1 of 1'],
    ]);
  });

  it('shows one setup line and no table when nothing is mapped (criterion 12)', () => {
    const root = matrix({
      features: declared,
      runs: [run('a', 'unit', [of(undefined), of(undefined)])],
    });
    expect(root.querySelector('table')).toBeNull();
    expect(live(root)).toMatch(/None of 2 tests .*featureMap/);
  });

  it('shows Unmapped beside more than ten features (criterion 13)', () => {
    const many = [...Array(12).keys()].map((i) => of([`f${i}`]));
    const root = matrix({ runs: [run('a', 'unit', [...many, of(undefined)])] });
    const first = grid(root);
    expect(first).toHaveLength(1 + 10 + 1);
    expect(first.at(-1)![0]).toBe('Unmapped');
    expect(root.querySelector('summary')!.textContent).toBe(
      'Show 2 more of 12 features',
    );
    expect(root.querySelector('details')!.textContent).not.toContain(
      'Unmapped',
    );
  });
});

const tag = (...tags: string[]) => result({ tags });
const groups = [{ prefix: 'promo', label: 'Promotions' }];

describe('<canary-tag-groups>', () => {
  it('counts per tag across suites, failing first', () => {
    const root = mount(
      TagGroups,
      siteFeed({
        tag_groups: groups,
        runs: [
          run('a', 'unit', [
            tag('promo:B'),
            tag('promo:A', 'promo:A'),
            tag('x'),
          ]),
          run('b', 'e2e', [
            result({ tags: ['promo:B'], status: 'failed' }),
            tag('promotion:C'),
            tag('promo:'),
          ]),
        ],
      }),
    );
    expect(grid(root)).toEqual([
      ['Tag', 'Passed', 'Suites', 'Last run'],
      ['B', '1/2 ✗', '2', '24h ago'],
      ['A', '1/1 ✓', '1', '24h ago'],
    ]);
    expect(root.textContent).toContain('a tag with no tests cannot appear');
  });

  it('counts suites by scope, dates a tag by its newest run, skips a blank key', () => {
    const a = run('same', 'unit', [tag('promo:A', 'promo: ')]);
    const older = {
      ...run('same', 'unit', [tag('promo:A')], {
        finished: iso(NOW - 3 * DAY),
      }),
      scope: { id: 'other', env: 'ci' },
    };
    for (const runs of [
      [a, older],
      [older, a],
    ]) {
      const root = mount(TagGroups, siteFeed({ tag_groups: groups, runs }));
      expect(grid(root).slice(1)).toEqual([['A', '2/2 ✓', '2', '24h ago']]);
    }
  });

  it('says when a configured group matched nothing, or none is configured', () => {
    const runs = [run('a', 'unit', [tag('x')])];
    const none = mount(TagGroups, siteFeed({ runs, tag_groups: groups }));
    expect(none.textContent).toContain('No test in a counted run is tagged');
    expect(live(mount(TagGroups, siteFeed({ runs })))).toContain(
      'No tag groups are configured',
    );
  });
});

/** Suites whose latest run must not count, and why each is named (S5). */
const test = of(['cart'], 'passed', { tags: ['promo:A'] });
const LEFT_OUT: [string, RunRecord[], RegExp][] = [
  [
    'dark',
    [run('gone', 'unit', [test], { finished: iso(NOW - 12 * DAY) })],
    /gone \(no run in 7 days, last run 12d ago\)/,
  ],
  [
    'cancelled',
    [run('gone', 'unit', [test], { status: 'cancelled' })],
    /gone \(cancelled\)/,
  ],
  [
    'shard-incomplete',
    [
      run('gone', 'unit', [test], {
        id: 'g-s1of2',
        shard: { index: 1, total: 2 },
      }),
    ],
    /gone \(only 1 of 2 parts reported\)/,
  ],
  [
    'run without per-test results',
    [{ ...run('gone', 'unit', [test]), results: null }],
    /gone \(no per-test results\)/,
  ],
];

describe.each(LEFT_OUT)('a %s run (criterion 14)', (_what, gone, named) => {
  const good = run('good', 'unit', [test]);
  it.each([
    ['matrix', FeatureMatrix],
    ['tag groups', TagGroups],
  ])('changes no count in the %s, and is named', (_panel, cls) => {
    const feed = (runs: RunRecord[]) => siteFeed({ runs, tag_groups: groups });
    const root = mount(cls, feed([good, ...gone]));
    expect(grid(root)).toEqual(grid(mount(cls, feed([good]))));
    expect(live(root)).toMatch(named);
    // Alone, it leaves nothing to count: no table, still named.
    const alone = mount(cls, feed(gone));
    expect(alone.querySelector('table')).toBeNull();
    expect(live(alone)).toMatch(named);
  });
});

describe('a list of eleven or more (criterion 15)', () => {
  const n = (count: number) => [...Array(count).keys()];
  const flakyRow = (i: number) => ({
    scope: SCOPE,
    suite: 'a',
    title: `t${i}`,
    file: 'test/a.test.ts',
    flaky_runs: 1,
    window_runs: 5,
  });
  const CASES: [
    string,
    CustomElementConstructor,
    (c: number) => object,
    string,
  ][] = [
    [
      'register',
      FlakySkipped,
      (c) => ({ register: n(c).map((i) => registerRow({ title: `t${i}` })) }),
      'skipped or removed tests',
    ],
    [
      'flaky',
      FlakySkipped,
      (c) => ({ runs: [runRecord()], flaky: n(c).map(flakyRow) }),
      'flaky tests',
    ],
    [
      'failed tests',
      Suites,
      (c) => ({
        runs: [
          run(
            'a',
            null,
            n(c).map((i) => result({ status: 'failed', title: `t${i}` })),
          ),
        ],
      }),
      'failed tests',
    ],
    [
      'runs',
      Suites,
      (c) => ({
        runs: n(c).map((i) =>
          runRecord({ id: `r${i}`, finished: iso(NOW - i * DAY) }),
        ),
      }),
      'runs',
    ],
    [
      'tag groups',
      TagGroups,
      (c) => ({
        tag_groups: groups,
        runs: [
          run(
            'a',
            null,
            n(c).map((i) => tag(`promo:${i}`)),
          ),
        ],
      }),
      'tags',
    ],
  ];

  // A suite's own row is a <details> too.
  const MORE = 'details > summary:not(.suite)';
  it.each(CASES)('%s: ten, then a native control', (_n, cls, feed, noun) => {
    const root = mount(cls, siteFeed(feed(13) as any));
    // <details>/<summary> is keyboard-operable with no script of ours.
    const summary = root.querySelector(MORE)!;
    expect(summary.textContent).toBe(`Show 3 more of 13 ${noun}`);
    expect(root.querySelectorAll(MORE)).toHaveLength(1);
    expect(
      summary.parentElement!.querySelectorAll('li, tbody tr'),
    ).toHaveLength(3);
    expect(
      mount(cls, siteFeed(feed(10) as any)).querySelector(MORE),
    ).toBeNull();
  });
});
