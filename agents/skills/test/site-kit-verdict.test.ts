// @vitest-environment happy-dom
// The band a project's page opens with. It must never read as a pass unless
// every declared suite has a current result and none failed.
import { afterEach, describe, expect, it } from 'vitest';
import { Verdict } from '../lib/site-kit/panels/verdict.js';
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
const declared = (...names: string[]) =>
  names.map((suite) => ({ scope: SCOPE, suite }));
const band = (over: Over) => {
  const root = mount(Verdict, siteFeed(over));
  return {
    root,
    tone: root.host.getAttribute('data-tone'),
    title: root.querySelector('h2')!.textContent,
    text: root.querySelector('[part="body"]')!.textContent,
    said: live(root),
  };
};
const failing = (over = {}) =>
  runRecord({
    status: 'failed',
    results: [result({ status: 'failed' })],
    ...over,
  });
const zero = { passed: 0, total: 0 };

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<canary-verdict> titles', () => {
  it.each([
    [['ts-engine'], 'The suite passed'],
    [['ts-engine', 'e2e', 'api'], 'All 3 suites passed'],
  ])('passes when every one of %j has a current pass', (names, title) => {
    const runs = names.map((suite) => runRecord({ suite, id: suite }));
    expect(band({ suites: declared(...names), runs })).toMatchObject({
      tone: 'pass',
      title,
    });
  });

  it('fails when any suite failed, and names the test', () => {
    const { tone, title, text } = band({
      suites: declared('ts-engine', 'e2e'),
      runs: [
        runRecord(),
        failing({
          suite: 'e2e',
          results: [result({ title: 'pays', status: 'failed' })],
        }),
      ],
    });
    expect({ tone, title }).toEqual({
      tone: 'fail',
      title: '1 of 2 suites failed',
    });
    expect(text).toContain('“pays” failed in e2e.');
  });

  it('counts several failed tests, timed out ones too', () => {
    const results = [
      result({ title: 'a', status: 'failed' }),
      result({ title: 'b', status: 'timed_out' }),
      result({ title: 'c' }),
    ];
    const { text } = band({
      suites: declared('ts-engine'),
      runs: [failing({ results })],
    });
    expect(text).toContain('2 tests failed in ts-engine.');
  });

  it('still fails when every failing test is quarantined, and says so', () => {
    const test = result({ title: 'parked', status: 'failed' });
    const { tone, text } = band({
      suites: declared('ts-engine'),
      runs: [failing({ results: [test] })],
      register: [registerRow({ title: 'parked', file: test.file })],
    });
    expect(tone).toBe('fail');
    expect(text).toContain('Every failing test in ts-engine is quarantined.');
  });

  it('says so when a failed run names no failing test', () => {
    const { text } = band({
      suites: declared('ts-engine'),
      runs: [failing({ results: [result()] })],
    });
    expect(text).toContain('with no failing test recorded');
  });

  it("keeps a real failure over another suite's missing parts", () => {
    const { tone } = band({
      suites: declared('ts-engine', 'e2e'),
      runs: [
        runRecord({ id: 'a-s1of2', shard: { index: 1, total: 2 } }),
        failing({ suite: 'e2e' }),
      ],
    });
    expect(tone).toBe('fail');
  });
});

describe('<canary-verdict> never calls an unmeasured suite a pass', () => {
  // #2084: a run where every test was skipped read "1 of 1" in green.
  it.each([
    ['every test was skipped', { totals: { ...zero, skipped: 5, total: 5 } }],
    ['no test was reported', { totals: zero }],
    [
      'every test was interrupted',
      { totals: { ...zero, interrupted: 5, total: 5 } },
    ],
    ['the run is a month old', { finished: iso(NOW - 30 * DAY) }],
    ['the run is dated in the future', { finished: iso(NOW + 3 * DAY) }],
    ['the run was cancelled', { status: 'cancelled' as const }],
    ['a part is missing', { id: 'r-s1of2', shard: { index: 1, total: 2 } }],
  ])('when %s', (_why, over) => {
    const { tone, title, text } = band({
      suites: declared('ts-engine'),
      runs: [runRecord(over)],
    });
    expect({ tone, title }).toEqual({
      tone: 'unproven',
      title: 'No current results',
    });
    expect(text).toContain('Nothing here says the tests pass today.');
  });

  it('when one of two suites has never reported, and names it', () => {
    const { tone, title, said } = band({
      suites: declared('ts-engine', 'e2e'),
      runs: [runRecord()],
    });
    expect({ tone, title }).toEqual({
      tone: 'unproven',
      title: '1 of 2 suites has no current result',
    });
    expect(said).toContain('No current result from e2e.');
  });

  it('when several have none', () => {
    const { title } = band({
      suites: declared('ts-engine', 'e2e', 'api'),
      runs: [runRecord()],
    });
    expect(title).toBe('2 of 3 suites have no current result');
  });

  it.each([
    ['null', null],
    ['empty', []],
  ])('when the declared suites are %s (D12)', (_what, suites) => {
    const { tone, title, said } = band({ suites, runs: [runRecord()] });
    expect({ tone, title }).toEqual({
      tone: 'unproven',
      title: '1 reported suite passed',
    });
    expect(said).toContain('No expected suites are declared');
  });

  it('when there are no runs at all', () => {
    const { tone, title, said } = band({});
    expect({ tone, title }).toEqual({
      tone: 'unproven',
      title: 'No current results',
    });
    expect(said).toContain('No suite has reported a run.');
  });
});

describe('<canary-verdict> says what the pass is worth', () => {
  const on = (label: string | undefined, over = {}) => {
    const r = runRecord(over);
    if (label !== undefined) r.run.ran_against = label;
    return r;
  };
  it.each([
    ['live', /ran, 24h ago\.(?! None| Some)/],
    ['mocked', /None ran against a live system\./],
    [undefined, /None of them says what it ran against\./],
  ])('when the run says %s', (label, expected) => {
    const { text } = band({ suites: declared('ts-engine'), runs: [on(label)] });
    expect(text).toMatch(expected);
  });

  it('ages by the oldest run that counts', () => {
    const { text } = band({
      suites: declared('ts-engine', 'e2e'),
      runs: [
        on('live'),
        on('live', { suite: 'e2e', id: 'e', finished: iso(NOW - 3 * DAY) }),
      ],
    });
    expect(text).toContain('the oldest 3d ago');
  });

  it('never shows a rate or an overall number (ADR 0036)', () => {
    const { root } = band({
      suites: declared('ts-engine'),
      runs: [runRecord()],
    });
    expect(root.textContent).not.toMatch(/%|score|overall|average|\/\s*10\b/i);
  });
});

describe('<canary-verdict> on the page', () => {
  it('links what is not measured to the panel that lists it', () => {
    const feed = { suites: declared('ts-engine'), runs: [runRecord()] };
    expect(band(feed).root.querySelector('a')).toBeNull();
    expect(band(feed).text).toMatch(/\d+ things not fully measured/);
    document.body.innerHTML = '<canary-reporting id="gaps"></canary-reporting>';
    expect(band(feed).root.querySelector('a')!.getAttribute('href')).toBe(
      '#gaps',
    );
  });

  it('drops the last answer when the feed is refused', () => {
    const { root } = band({
      suites: declared('ts-engine'),
      runs: [runRecord()],
    });
    const host = root.host as InstanceType<typeof Verdict>;
    expect(host.getAttribute('data-tone')).toBe('pass');
    host.refuse('Feed refused.');
    expect(host.getAttribute('data-tone')).toBe('unproven');
    expect(root.querySelector('h2')!.textContent).toBe('No result to show');
    expect(live(root)).toBe('Feed refused.');
  });
});
