// @vitest-environment happy-dom
//
// What one row of <canary-suites> says (#1151, criteria 9, 10, 15).

import { afterEach, describe, expect, it } from 'vitest';
import { Suites } from '../lib/site-kit/panels/suites.js';
import {
  DAY,
  NOW,
  SCOPE,
  iso,
  live,
  mount,
  result,
  runRecord,
  siteFeed,
} from './site-kit-helpers.js';

afterEach(() => {
  document.body.innerHTML = '';
});

const OTHER = { id: 'other', env: 'ci' };
const suites = (feed: object) => mount(Suites, siteFeed(feed));
const small = (root: ShadowRoot) =>
  root.querySelector('.counts small')!.textContent;
const names = (root: ShadowRoot) =>
  [...root.querySelectorAll('.name')].map((n) => n.textContent);
const failed = (over: object = {}) =>
  runRecord({
    status: 'failed',
    results: [result({ status: 'failed' })],
    ...over,
  });
const half = (over: object = {}) =>
  runRecord({ id: 'r-s1of2', shard: { index: 1, total: 2 }, ...over });
const badDate = () => {
  const record = runRecord();
  record.run.finished_at = '2026-13-01T00:00:00Z';
  return record;
};
const skippedFive = { passed: 3, skipped: 2, total: 5 };

describe('a suite’s state in words, and its newest mark', () => {
  it.each([
    ['passed', runRecord(), 'Passed', 'passing', 'passed'],
    ['failed', failed(), 'Failed', 'failing', 'failed'],
    [
      'passed over a failed total',
      runRecord({ totals: { passed: 1, failed: 1, total: 2 } }),
      'Failed',
      'failing',
      'failed',
    ],
    [
      'cancelled',
      runRecord({ status: 'cancelled' }),
      'Cancelled',
      'cancelled',
      'cancelled',
    ],
    [
      'missing a part',
      half(),
      'Only 1 of 2 parts reported',
      'incomplete',
      'incomplete',
    ],
    [
      'old',
      runRecord({ finished: iso(NOW - 12 * DAY) }),
      'No run in 7 days',
      'dark',
      'passed',
    ],
    ['undated', badDate(), 'No finish time', 'undated', 'passed'],
    [
      'dated ahead',
      runRecord({ finished: iso(NOW + 3 * DAY) }),
      'Dated in the future',
      'future',
      'passed',
    ],
  ])('%s', (_what, record, said, state, mark) => {
    const root = suites({ runs: [record] });
    expect(root.querySelector('.counts .state')!.textContent).toBe(said);
    expect(root.querySelector('.rows > li')!.getAttribute('data-state')).toBe(
      state,
    );
    expect(root.querySelector('.strip i')!.getAttribute('data-run')).toBe(mark);
  });
});

describe('the row', () => {
  it('counts tests, and says how many were skipped', () => {
    const totals = { passed: 3, total: 3 };
    expect(small(suites({ runs: [runRecord({ totals })] }))).toBe('3 tests');
    expect(small(suites({ runs: [runRecord({ totals: skippedFive })] }))).toBe(
      '3 tests, 2 skipped',
    );
  });

  it('gives no count for a run with a part missing', () => {
    expect(small(suites({ runs: [half()] }))).toBe('');
  });

  it('calls one failed run a failure, not a streak', () => {
    expect(small(suites({ runs: [failed()] }))).not.toContain('in a row');
  });

  it('shows the target, the age and the number of runs', () => {
    const root = suites({ runs: [runRecord()] });
    expect(root.querySelector('.against')!.textContent).toMatch(
      /^Target unknown/,
    );
    expect(root.querySelector('.against small')!.textContent).toBe('24h ago');
    expect(root.querySelector('.more')!.textContent).toBe('1 run');
  });

  it('shows the declared level', () => {
    const declared = [{ scope: SCOPE, suite: 'a', level: 'unit' }];
    expect(
      suites({ suites: declared }).querySelector('.who')!.textContent,
    ).toBe('a unit');
  });

  it('names the scope when the feed has several, in the table too', () => {
    const root = suites({ runs: [runRecord(), runRecord({ scope: OTHER })] });
    expect(names(root)).toEqual([
      'canary/ci · ts-engine',
      'other/ci · ts-engine',
    ]);
    expect(root.querySelector('.scroll')!.getAttribute('aria-label')).toBe(
      'Runs of canary/ci · ts-engine',
    );
  });

  it('widens the marks of a short strip, and says what they are', () => {
    const strip = suites({ runs: [half()] }).querySelector('.strip')!;
    expect(strip.className).toBe('strip few');
    expect(strip.getAttribute('aria-label')).toContain('1 unfinished');
  });
});

describe('the runs table', () => {
  it('marks a failed run, and splits its tests', () => {
    expect(
      suites({ runs: [failed()] })
        .querySelector('tbody tr')!
        .getAttribute('data-state'),
    ).toBe('failing');
    const cells = suites({
      runs: [runRecord({ totals: skippedFive })],
    }).querySelectorAll('tbody td');
    expect(cells[2].textContent).toBe('3 passed, 2 skipped');
  });

  it('names the rest of a long table as its continuation', () => {
    const runs = Array.from({ length: 11 }, (_, i) =>
      runRecord({ id: `r-${i}`, finished: iso(NOW - (i + 1) * 3_600_000) }),
    );
    const labels = [...suites({ runs }).querySelectorAll('.scroll')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'Runs of ts-engine',
      'Runs of ts-engine, continued',
    ]);
  });
});

describe('the list of suites', () => {
  const eleven = Array.from({ length: 11 }, (_, i) =>
    runRecord({ id: `r-${i}`, suite: `s${i}` }),
  );

  it('puts failing suites first and keeps the rest in order', () => {
    const root = suites({
      runs: [...eleven.slice(0, 2), failed({ suite: 'broken' })],
    });
    expect(names(root)).toEqual(['broken', 's0', 's1']);
  });

  it('shows ten, then the rest behind a native control', () => {
    const root = suites({ runs: [...eleven, failed({ suite: 'broken' })] });
    const body = root.querySelector('[part="body"]')!;
    expect(body.querySelectorAll(':scope > .rows > li')).toHaveLength(10);
    expect(names(root)[0]).toBe('broken');
    const more = body.querySelector(':scope > details')!;
    expect(more.querySelector('summary')!.textContent).toContain('2');
    expect(more.querySelectorAll(':scope > .rows > li')).toHaveLength(2);
  });
});

describe('what the panel says it cannot show', () => {
  it('does not call a run with a missing part one that counted no tests', () => {
    expect(live(suites({ runs: [half()] }))).not.toContain('counted no tests');
  });

  it('warns about a short list of failures only when a suite failed', () => {
    expect(live(suites({ runs: [runRecord()] }))).not.toContain('did not send');
    expect(live(suites({ runs: [failed({ results: null })] }))).toContain(
      'did not send',
    );
  });
});

describe('a failed test the totals miss', () => {
  it.each([
    ['all passed', { passed: 3, total: 3 }],
    ['nothing counted', { passed: 0, skipped: 1, total: 1 }],
  ])('%s: the row says failed and gives no pass rate', (_what, totals) => {
    const results = [result({ status: 'failed' })];
    // The builder counts totals from `results`, so the list goes on after it.
    const root = suites({ runs: [{ ...runRecord({ totals }), results }] });
    expect(root.querySelector('.counts .state')!.textContent).toBe('Failed');
    expect(small(root)).toContain(
      '1 failed test listed, but not in the totals',
    );
    expect(root.textContent).not.toMatch(/100\.0%|3 passed/);
  });
});
