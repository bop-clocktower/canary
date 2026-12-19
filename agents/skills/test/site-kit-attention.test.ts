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
    expect(text[3]).toContain('dark, last run 12d ago');
    expect(text.slice(4, 6).join()).toMatch(/cancelled.*1 of 3 shards/);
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
      '1 of 2 shards reported, 2 failed tests so far',
    );
  });
});

describe('<canary-attention> links', () => {
  const links = (root: ShadowRoot) =>
    [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));

  it('links to the CI run, and to a panel only when it is on the page', () => {
    document.body.innerHTML = '<canary-flaky id="canary-flaky"></canary-flaky>';
    expect(links(mount(Attention, everything))).toEqual([
      CI,
      '#canary-flaky',
      '#canary-flaky',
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
      'Nothing needs attention in 1 suite(s) measured.',
    );
    expect(live(root)).toBe('1 measure(s) were not assessed.');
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
    expect(live(root)).toBe('No quarantine ledger was read.');
  });

  it('names how many suites have no run that counts', () => {
    const none = runRecord({
      suite: 'none',
      totals: { passed: 0, total: 0 },
    });
    const root = mount(Attention, siteFeed({ runs: [passing, none] }));
    expect(live(root)).toContain('1 of 2 suites have no run that counts.');
  });
});
