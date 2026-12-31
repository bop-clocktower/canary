// @vitest-environment happy-dom
// <canary-attention>: one planted case per rule, in order (#1151, criteria 10
// and 11).
import { afterEach, describe, expect, it } from 'vitest';
import { Attention } from '../lib/site-kit/panels/attention.js';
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

const CI = 'https://ci.example.test/1';
const withCi = (r: ReturnType<typeof runRecord>, ci_url: string) => ({
  ...r,
  run: { ...r.run, ci_url },
});
const failed = [
  result({ status: 'failed' }),
  result({ status: 'timed_out' }),
  result(),
];
const passing = runRecord({ suite: 'good', results: [result()] });
const flakyRow = (suite: string, title: string) => ({
  scope: SCOPE,
  suite,
  title,
  file: 'test/a.test.ts',
  flaky_runs: 1,
  window_runs: 5,
});
const day = (n: number) => iso(NOW + n * DAY).slice(0, 10);

/** The rules in the spec's order, each with the part of a feed that trips it. */
const everything = siteFeed({
  suites: ['never', 'good'].map((suite) => ({ scope: SCOPE, suite })),
  runs: [
    runRecord({ suite: 'stopped', id: 'c', status: 'cancelled' }),
    runRecord({ suite: 'part', id: 'p-s1of3', shard: { index: 1, total: 3 } }),
    runRecord({ suite: 'old', id: 'o', finished: iso(NOW - 12 * DAY) }),
    withCi(
      runRecord({ suite: 'red', id: 'f', status: 'failed', results: failed }),
      CI,
    ),
    passing,
  ],
  flaky: [flakyRow('good', 'a'), flakyRow('good', 'b'), flakyRow('red', 'c')],
  assessments: [
    assessment({ metric: 'm-degraded', status: 'degraded' }),
    assessment({ metric: 'm-critical', status: 'critical' }),
    assessment({ metric: 'm-fine' }),
  ],
  register: [
    registerRow({ title: 'late', expires_on: day(-1) }),
    registerRow({ title: 'today', expires_on: day(0) }),
    registerRow({ title: 'open', expires_on: null }),
  ],
});
const items = (root: ShadowRoot) => [...root.querySelectorAll('[data-kind]')];
const kinds = (root: ShadowRoot) =>
  items(root).map((i) => i.getAttribute('data-kind'));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<canary-attention> (criterion 10)', () => {
  it('lists one item per planted case, most serious first', () => {
    const root = mount(Attention, everything);
    expect(kinds(root)).toEqual([
      'failed',
      'critical',
      'never-reported',
      'dark',
      'partial',
      'partial',
      'expired',
      'degraded',
      'flaky',
      'flaky',
    ]);
    const text = items(root).map((i) => i.textContent);
    expect(text[0]).toContain('red: latest run failed, 2 of 3 tests');
    expect(text[3]).toContain('no run in 7 days, last run 12d ago');
    expect(text.slice(4, 6).join()).toMatch(/cancelled.*1 of 3 parts/);
    expect(text[6]).toContain(`late: quarantine expired on ${day(-1)}`);
    expect(text.join()).toMatch(/good: 2 flaky tests.*red: 1 flaky test/);
  });

  it('reads an expiry as the end of that day in UTC', () => {
    const at = (now: number) =>
      kinds(
        mount(
          Attention,
          siteFeed({ register: [registerRow({ expires_on: '2026-10-06' })] }),
          now,
        ),
      );
    expect(at(Date.parse('2026-10-06T23:59:59Z'))).toEqual([]);
    expect(at(Date.parse('2026-10-07T00:00:00Z'))).toEqual(['expired']);
  });

  it('says so when a failed run marks no test as failed', () => {
    const runs = [runRecord({ status: 'failed', results: [result()] })];
    expect(mount(Attention, siteFeed({ runs })).textContent).toContain(
      'with no failing test recorded',
    );
  });

  it('does not hide failures inside a partial run', () => {
    const runs = [
      runRecord({
        id: 'x-s1of2',
        shard: { index: 1, total: 2 },
        status: 'failed',
        results: failed,
      }),
    ];
    expect(mount(Attention, siteFeed({ runs })).textContent).toContain(
      '1 of 2 parts reported, 2 failed tests so far',
    );
  });
});

const OTHER = { id: 'other', env: 'ci' };
const text = (over: object, now = NOW) =>
  items(mount(Attention, siteFeed(over as any), now)).map((i) => i.textContent);

describe('<canary-attention> never calls a problem clear', () => {
  it('lists failed tests inside a run that reported passed', () => {
    const runs = [runRecord({ status: 'passed', results: failed })];
    expect(text({ runs })[0]).toContain(
      'latest run reported passed, but 2 of 3 tests failed',
    );
  });

  it('lists a flaky test whose suite has no run', () => {
    const feed = { runs: [passing], flaky: [flakyRow('retired', 'a')] };
    expect(text(feed).join()).toMatch(/retired: 1 flaky test/);
  });

  it('says a partial run failed even when no test is marked failed', () => {
    const shard = { index: 1, total: 2 };
    const runs = [
      runRecord({
        id: 'x-s1of2',
        shard,
        status: 'failed',
        results: [result()],
      }),
    ];
    expect(text({ runs })[0]).toContain(
      '1 of 2 parts reported, and it failed with no failing test recorded',
    );
  });

  it.each([
    ['2026-13-99T99:99:99Z', 'no real finish time'],
    [iso(NOW + 3 * DAY), 'dated in the future'],
  ])('lists a latest run finished at %s', (finished, why) => {
    const good = runRecord({ results: [result()] });
    const root = mount(
      Attention,
      siteFeed({
        runs: [{ ...good, run: { ...good.run, finished_at: finished } }],
      }),
    );
    expect(kinds(root)).toEqual(['dark']);
    expect(root.textContent).toContain(why);
  });

  it('tells two scopes with the same names apart', () => {
    const row = (scope: object) => ({ ...flakyRow('good', 'a'), scope });
    const found = text({
      runs: [passing, { ...passing, scope: OTHER }],
      flaky: [row(SCOPE), row(OTHER), row({ ...SCOPE, env: 'night' })],
      assessments: [SCOPE, OTHER].map((scope) => ({
        ...assessment({ metric: 'm', status: 'critical' }),
        scope,
      })),
      register: [SCOPE, OTHER].map((scope) => ({
        ...registerRow({ title: 't', expires_on: day(-1) }),
        scope,
      })),
    });
    expect(found).toHaveLength(7);
    expect(new Set(found).size).toBe(7);
    expect(found.filter((t) => t!.includes('1 flaky test'))).toHaveLength(3);
  });
});

describe('<canary-attention> links', () => {
  const links = (root: ShadowRoot) =>
    [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));

  it('links to the CI run, and to a panel only when it is on the page', () => {
    document.body.innerHTML =
      '<canary-flaky-skipped id="canary-flaky-skipped"></canary-flaky-skipped>';
    expect(links(mount(Attention, everything))).toEqual([
      CI,
      '#canary-flaky-skipped',
      '#canary-flaky-skipped',
      '#canary-flaky-skipped',
    ]);
  });

  it('links a sharded run to the shard that failed, and a partial run to CI', () => {
    const shard = (
      index: number,
      status: 'passed' | 'failed',
      url: string,
      total = 2,
    ) =>
      withCi(
        runRecord({
          id: `x-s${index}of${total}`,
          shard: { index, total },
          status,
          results: status === 'failed' ? failed : [result()],
        }),
        url,
      );
    const runs = [
      shard(1, 'passed', `${CI}/ok`),
      shard(2, 'failed', `${CI}/bad`),
    ];
    expect(links(mount(Attention, siteFeed({ runs })))).toEqual([`${CI}/bad`]);
    const part = [shard(1, 'passed', `${CI}/part`, 3)];
    expect(links(mount(Attention, siteFeed({ runs: part })))).toEqual([
      `${CI}/part`,
    ]);
  });

  it('never makes a link of a ci_url that is not a web address', () => {
    const bad = withCi(
      runRecord({ status: 'failed', results: failed }),
      'javascript:alert(1)',
    );
    const root = mount(Attention, siteFeed({ runs: [bad] }));
    expect(kinds(root)).toEqual(['failed']);
    expect(links(root)).toEqual([]);
  });
});

describe('<canary-attention> with nothing to list (criterion 11)', () => {
  it('says what was measured and how many measures were not', () => {
    const root = mount(
      Attention,
      siteFeed({
        runs: [passing],
        assessments: [
          assessment({ status: 'not-assessed', value: null, reason: 'x' }),
        ],
      }),
    );
    expect(root.textContent).toContain(
      'Nothing needs attention in the 1 suite measured.',
    );
    expect(live(root)).toContain('1 measure was not assessed.');
  });

  it.each([
    ['no runs', {}],
    [
      'a run that counted no tests',
      { runs: [runRecord({ totals: { passed: 0, total: 0 } })] },
    ],
  ])('abstains over %s', (_what, over) => {
    const root = mount(Attention, siteFeed(over));
    expect(root.textContent).not.toContain('Nothing needs attention');
    expect(live(root)).toContain('cannot say that nothing is wrong');
  });

  it('names an unread quarantine ledger as that, not as a measure', () => {
    const unread = assessment({
      source: 'canary.katana',
      metric: 'register',
      status: 'not-assessed',
      value: null,
      reason: 'no ledger',
    });
    const root = mount(
      Attention,
      siteFeed({ runs: [passing], assessments: [unread] }),
    );
    expect(live(root)).toContain('No quarantine ledger was read.');
    expect(live(root)).not.toMatch(/measures? (was|were) not assessed/);
    // Rows in the register mean a ledger was read after all.
    const rows = siteFeed({
      runs: [passing],
      assessments: [unread],
      register: [registerRow()],
    });
    expect(live(mount(Attention, rows))).not.toContain('No quarantine ledger');
    // Only its register marker is the ledger; another measure is a measure.
    const other = { ...unread, metric: 'deleted-tests' };
    expect(
      live(
        mount(Attention, siteFeed({ runs: [passing], assessments: [other] })),
      ),
    ).toContain('1 measure was not assessed.');
  });

  it('says which of its questions the feed gave no answer to', () => {
    const bare = siteFeed({
      runs: [{ ...passing, results: null }],
      suites: null,
    });
    const said = live(mount(Attention, bare));
    expect(said).toContain('No expected suites are declared');
    expect(said).toContain('flakiness was not measured');
    expect(said).toContain('No quality measures are in the feed.');
    const full = siteFeed({
      runs: [passing],
      suites: [{ scope: SCOPE, suite: 'good' }],
      assessments: [assessment()],
    });
    expect(live(mount(Attention, full))).toBe('');
  });

  it('names how many suites have no run that counts', () => {
    const none = runRecord({
      suite: 'none',
      totals: { passed: 0, total: 0 },
    });
    const root = mount(Attention, siteFeed({ runs: [passing, none] }));
    expect(live(root)).toMatch(
      /1 of 2 suites has no run that counts\. .*none: no tests counted\./,
    );
  });
});
