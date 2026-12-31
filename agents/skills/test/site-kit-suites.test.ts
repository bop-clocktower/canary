// @vitest-environment happy-dom
// <canary-suites>: one row per suite, its latest result and every run.
import { describe, expect, it } from 'vitest';
import { Suites } from '../lib/site-kit/panels/suites.js';
import {
  DAY,
  iso,
  live,
  mount,
  NOW,
  registerRow,
  result,
  runRecord,
  SCOPE,
  siteFeed,
} from './site-kit-helpers.js';

type Over = Partial<ReturnType<typeof siteFeed>>;
const panel = (over: Over) => mount(Suites, siteFeed(over));
const declared = (...names: string[]) =>
  names.map((suite) => ({ scope: SCOPE, suite }));
const suiteRows = (root: ShadowRoot) => [
  ...root.querySelectorAll('li[data-state]'),
];
const states = (root: ShadowRoot) =>
  suiteRows(root).map((li) => li.getAttribute('data-state'));
/** Each run row as its cell text: finished, result, tests, rate, target. */
const table = (root: ParentNode) =>
  [...root.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.children].map((c) => c.textContent),
  );
const rates = (root: ParentNode) => table(root).map((r) => r[3]);
const broken = (root: ShadowRoot) =>
  [...root.querySelectorAll('.broken li strong')].map((n) => n.textContent);
const totals = (over: Record<string, number>) => ({
  passed: 0,
  failed: 0,
  flaky: 0,
  skipped: 0,
  timed_out: 0,
  interrupted: 0,
  total: 0,
  ...over,
});
const shard = (index: number, over = {}) =>
  runRecord({ id: `r-s${index}of2`, shard: { index, total: 2 }, ...over });

describe('<canary-suites> states (criterion 10)', () => {
  it('passes a suite whose latest run passed inside the window', () => {
    const root = panel({ suites: declared('ts-engine'), runs: [runRecord()] });
    expect(states(root)).toEqual(['passing']);
    expect(root.querySelector('li')!.textContent).toContain('ts-engine');
    expect(root.querySelector('.counts .state')!.textContent).toBe('Passed');
  });

  it('fails when any shard of the latest run failed, and opens that row', () => {
    const root = panel({ runs: [shard(1), shard(2, { status: 'failed' })] });
    expect(states(root)).toEqual(['failing']);
    expect(root.querySelector('li > details')!.hasAttribute('open')).toBe(true);
  });

  it('keeps a passing row closed', () => {
    const root = panel({ runs: [runRecord()] });
    expect(root.querySelector('li > details')!.hasAttribute('open')).toBe(
      false,
    );
  });

  it('shows a cancelled latest run as cancelled, never passing', () => {
    expect(
      states(panel({ runs: [runRecord({ status: 'cancelled' })] })),
    ).toEqual(['cancelled']);
  });

  it('goes dark after DARK_AFTER_DAYS whatever the status was', () => {
    const root = panel({
      suites: declared('stale', 'fresh'),
      runs: [
        runRecord({ suite: 'stale', finished: iso(NOW - 8 * DAY) }),
        runRecord({ suite: 'fresh', finished: iso(NOW - 6 * DAY) }),
      ],
    });
    expect(states(root)).toEqual(['dark', 'passing']);
    expect(root.textContent).toContain('No run in 7 days');
  });

  it('gives a declared suite with no run no strip and no runs to open', () => {
    const root = panel({
      suites: declared('ts-engine', 'e2e'),
      runs: [runRecord()],
    });
    expect(states(root)).toEqual(['passing', 'never-reported']);
    const never = suiteRows(root)[1];
    expect(never.textContent).toContain('Never reported');
    // An empty strip would read as "no failures", which nothing measured.
    expect(never.querySelector('.strip, details, .against')).toBeNull();
  });

  it('shows an undeclared suite that reported anyway', () => {
    const root = panel({
      suites: declared('ts-engine'),
      runs: [runRecord({ suite: 'extra' })],
    });
    expect(states(root)).toEqual(['never-reported', 'passing']);
  });

  it.each([
    ['null', null],
    ['empty', []],
  ])('with suites %s, says none are declared (D12)', (_what, suites) => {
    const root = panel({ suites, runs: [runRecord()] });
    expect(live(root)).toContain('No expected suites are declared');
    expect(states(root)).toEqual(['passing']);
    const none = panel({ suites });
    expect(none.querySelector('ul')).toBeNull();
    expect(live(none)).toContain('No suite has reported a run.');
  });
});

describe('<canary-suites> strip', () => {
  const runs = [
    runRecord({ id: 'new' }),
    runRecord({ id: 'old', status: 'failed', finished: iso(NOW - 2 * DAY) }),
  ];

  it('reads oldest first, and says so in words', () => {
    const strip = panel({ runs }).querySelector('.strip')!;
    expect(
      [...strip.querySelectorAll('i')].map((i) => i.getAttribute('data-run')),
    ).toEqual(['failed', 'passed']);
    expect(strip.getAttribute('aria-hidden')).toBeNull();
    expect(strip.getAttribute('role')).toBe('img');
    expect(strip.getAttribute('aria-label')).toBe(
      'Last 2 runs, oldest first: 1 passed, 1 failed',
    );
  });

  it('draws the newest thirty at most', () => {
    const many = Array.from({ length: 31 }, (_, i) =>
      runRecord({
        id: `r${i}`,
        finished: iso(NOW - (i + 1) * 3_600_000),
        status: i === 30 ? 'failed' : 'passed',
      }),
    );
    const strip = panel({ runs: many }).querySelector('.strip')!;
    expect(strip.querySelectorAll('i')).toHaveLength(30);
    expect(strip.querySelector('[data-run="failed"]')).toBeNull();
  });

  it('counts failures in a row from the newest run', () => {
    const three = [1, 2, 3].map((d) =>
      runRecord({
        id: `r${d}`,
        finished: iso(NOW - d * DAY),
        status: d === 3 ? 'passed' : 'failed',
      }),
    );
    expect(panel({ runs: three }).textContent).toContain(
      '2 failed runs in a row',
    );
  });
});

describe('<canary-suites> runs and pass rate (criterion 9)', () => {
  it('shows 996/1000 as 99.6%, never 100%', () => {
    const run = runRecord({
      status: 'failed',
      totals: totals({ passed: 996, failed: 4, total: 1000 }),
    });
    const root = panel({ runs: [run] });
    expect(rates(root)).toEqual(['99.6%']);
    expect(root.textContent).toContain('996 of 1,000 passed');
  });

  it.each([
    ['only skipped tests', totals({ skipped: 3, total: 3 })],
    ['no tests at all', totals({})],
  ])('shows — for a run of %s, never 0%% or 0/0', (_what, t) => {
    const root = panel({ runs: [runRecord({ totals: t })] });
    expect(rates(root)).toEqual(['—']);
    expect(root.textContent).not.toMatch(/0\.0%|0\/0|0 of 0/);
    expect(live(root)).toContain('1 run counted no tests');
    // #2084: nor a green row, which says the opposite of the count beside it.
    expect(states(root)).toEqual(['dark']);
    expect(root.querySelector('.counts .state')!.textContent).toBe(
      'No tests counted',
    );
  });

  it('shows — for a run missing parts, never its own full count (#1200)', () => {
    const root = panel({
      runs: [shard(1, { totals: totals({ passed: 40, total: 40 }) })],
    });
    expect(states(root)).toEqual(['incomplete']);
    expect(rates(root)).toEqual(['—']);
    expect(root.textContent).not.toMatch(/40\/40|40 passed|100\.0%/);
    expect(root.textContent).toContain('1 of 2 parts reported');
    expect(live(root)).toContain('1 run is missing parts');
  });

  it('counts a recovered flake as a pass', () => {
    const t = totals({ passed: 1, flaky: 1, total: 2 });
    expect(rates(panel({ runs: [runRecord({ totals: t })] }))).toEqual([
      '100.0%',
    ]);
  });

  it('counts the shards of one run once', () => {
    const half = {
      status: 'failed',
      totals: totals({ passed: 1, failed: 1, total: 2 }),
    };
    const root = panel({ runs: [shard(1, half), shard(2, half)] });
    expect(rates(root)).toEqual(['50.0%']);
    expect(root.textContent).toContain('2 of 4 passed');
  });

  it('leaves interrupted tests out of the rate, and announces them', () => {
    const run = runRecord({
      status: 'cancelled',
      totals: totals({ passed: 100, interrupted: 900, total: 1000 }),
    });
    const root = panel({ runs: [run] });
    expect(table(root)[0].slice(1, 4)).toEqual([
      'Cancelled',
      '100 passed, 900 interrupted',
      '100.0%',
    ]);
    expect(live(root)).toContain('1 run was interrupted');
  });

  it('lists runs newest first, and an undated one says so', () => {
    const undated = runRecord({ id: 'bad' });
    undated.run.finished_at = '2026-13-01T00:00:00Z';
    const root = panel({
      runs: [
        undated,
        runRecord({ id: 'old', finished: iso(NOW - 3 * DAY) }),
        runRecord({ id: 'new' }),
      ],
    });
    expect(table(root).map((r) => r[0])).toEqual([
      '2026-10-05 12:00',
      '2026-10-03 12:00',
      'No date',
    ]);
    expect(root.querySelector('time')!.getAttribute('datetime')).toBe(
      iso(NOW - DAY),
    );
    expect(live(root)).toContain('1 run has no real finish time.');
  });
});

describe('<canary-suites> failed tests', () => {
  it('lists failed and timed out tests with what they check and where', () => {
    const root = panel({
      runs: [
        runRecord({
          status: 'failed',
          results: [
            result({
              title: 'pays',
              status: 'failed',
              area: 'checkout',
              description: 'Pays by card.',
            }),
            result({ title: 'waits', status: 'timed_out' }),
            result({ title: 'skips', status: 'skipped' }),
            result({ title: 'fine' }),
          ],
        }),
      ],
    });
    expect(broken(root)).toEqual(['pays', 'waits']);
    const first = root.querySelector('.broken li')!.textContent;
    expect(first).toContain('Pays by card.');
    expect(first).toContain('test/a.test.ts in checkout');
  });

  const parked = (over = {}) =>
    panel({
      runs: [
        runRecord({
          status: 'failed',
          results: [
            result({ title: 'broken', status: 'failed' }),
            result({ title: 'parked', status: 'failed' }),
          ],
        }),
      ],
      register: [registerRow({ title: 'parked', ...over })],
    });

  it('counts a quarantined failure instead of listing it', () => {
    const root = parked();
    expect(broken(root)).toEqual(['broken']);
    expect(root.textContent).toContain('1 failing test is quarantined.');
  });

  it('a register row from another scope does not quarantine', () => {
    const root = parked({ scope: { id: 'other', env: 'ci' } });
    expect(broken(root)).toEqual(['broken', 'parked']);
    expect(root.textContent).not.toContain('quarantined');
  });

  it("lists only the latest run's failures", () => {
    const root = panel({
      runs: [
        runRecord({
          id: 'old',
          status: 'failed',
          finished: iso(NOW - 3 * DAY),
          results: [result({ status: 'failed' })],
        }),
        runRecord({ id: 'new', results: [result()] }),
      ],
    });
    expect(broken(root)).toEqual([]);
  });

  it.each([
    ['sent no per-test results', runRecord({ status: 'failed' })],
    [
      'is missing a part',
      shard(1, { status: 'failed', results: [result({ status: 'failed' })] }),
    ],
  ])('says the list may be short when the run %s', (_what, run) => {
    expect(live(panel({ runs: [run] }))).toContain(
      'The latest run of ts-engine did not send every test’s result',
    );
  });
});
