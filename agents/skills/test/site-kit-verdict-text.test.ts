// @vitest-environment happy-dom
//
// What the verdict band says, sentence by sentence (#1151), and that the
// picker's card, drawn from the trimmed feed, says the same.

import { afterEach, describe, expect, it } from 'vitest';
import { Verdict } from '../lib/site-kit/panels/verdict.js';
import { trimFeed } from '../lib/site-kit/site-card.js';
import { verdictOf } from '../lib/site-kit/verdict.js';
import { list } from '../lib/site-kit/words.js';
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

afterEach(() => {
  document.body.innerHTML = '';
});

const OTHER = { id: 'other', env: 'ci' };
const declare = (...names: string[]) =>
  names.map((suite) => ({ scope: SCOPE, suite }));
const verdict = (feed: object) => mount(Verdict, siteFeed(feed));
const text = (feed: object) =>
  verdict(feed).querySelector('[part="body"]')!.textContent!;
const against = (label: string | undefined, over: object = {}) => {
  const record: any = runRecord(over);
  if (label) record.run.ran_against = label;
  return record;
};
const failed = (over: object = {}) =>
  runRecord({
    status: 'failed',
    results: [result({ status: 'failed' })],
    ...over,
  });
/** Totals say all passed; the list has a failure. The contract allows it. */
const missed = (totals: object = { passed: 1, total: 1 }) =>
  // The builder counts totals from `results`, so the list goes on after it.
  ({ ...runRecord({ totals }), results: [result({ status: 'failed' })] });
const half = (over: object = {}) =>
  runRecord({ id: 'r-s1of2', shard: { index: 1, total: 2 }, ...over });

describe('what failed', () => {
  it('a run that says failed is a failure even with a part missing', () => {
    const root = verdict({
      suites: declare('ts-engine'),
      runs: [half({ status: 'failed', results: [result()] })],
    });
    expect(root.host.getAttribute('data-tone')).toBe('fail');
  });

  it('counts from the totals of a suite that sent no list', () => {
    const totals = { passed: 0, failed: 2, total: 2 };
    expect(
      text({ runs: [failed(), failed({ suite: 'b', results: null, totals })] }),
    ).toContain('3 tests failed in ts-engine and b.');
  });

  it('names the scope when the feed has several', () => {
    expect(text({ runs: [failed(), runRecord({ scope: OTHER })] })).toContain(
      'failed in canary/ci · ts-engine.',
    );
  });

  it('never names a suite whose failures are all quarantined beside a broken one', () => {
    const parked = failed({
      results: [result({ title: 'parked', status: 'failed' })],
    });
    const said = text({
      runs: [
        parked,
        failed({
          suite: 'b',
          results: [result({ title: 'pays', status: 'failed' })],
        }),
      ],
      register: [registerRow({ title: 'parked' })],
    });
    expect(said).toContain('“pays” failed in b.');
    expect(said).toContain('Every failing test in ts-engine is quarantined.');
  });

  it('says a suite crashed when no test of it is recorded as failing', () => {
    const crashed = runRecord({ status: 'failed', results: [result()] });
    expect(text({ runs: [crashed, failed({ suite: 'b' })] })).toContain(
      'ts-engine failed with no failing test recorded.',
    );
  });

  it('a listed failure counts in a run that says it passed', () => {
    const root = verdict({
      suites: declare('ts-engine'),
      runs: [missed()],
    });
    expect(root.host.getAttribute('data-tone')).toBe('fail');
  });

  it('a listed failure counts when the totals counted nothing', () => {
    const root = verdict({
      runs: [missed({ passed: 0, skipped: 1, total: 1 })],
    });
    expect(root.host.getAttribute('data-tone')).toBe('fail');
  });

  it('does not also say nothing here passes', () => {
    expect(text({ runs: [half({ status: 'failed' })] })).not.toContain(
      'Nothing here says',
    );
  });
});

describe('how much ran', () => {
  it('leaves skipped tests out of the count', () => {
    const totals = { passed: 3, skipped: 2, total: 5 };
    expect(text({ runs: [runRecord({ totals })] })).toContain(
      '3 tests ran, 24h ago.',
    );
  });

  it('counts a failed test as one that ran', () => {
    expect(text({ runs: [failed()] })).toContain('1 test ran, 24h ago.');
  });

  it('gives no count for a run with a part missing', () => {
    expect(
      text({
        runs: [
          half({ status: 'failed', results: [result({ status: 'failed' })] }),
        ],
      }),
    ).not.toContain('ran,');
  });

  it('says how many tests were interrupted', () => {
    const totals = { passed: 3, interrupted: 2, total: 5 };
    expect(text({ runs: [runRecord({ totals })] })).toContain(
      '2 tests were interrupted.',
    );
  });
});

describe('what it ran against', () => {
  it.each([
    ['nothing said', [undefined, undefined], 'None of them says what it ran'],
    ['no live run', ['mocked', 'mocked'], 'None ran against a live system.'],
    [
      'live beside mocked',
      ['live', 'mocked'],
      'Some tests in b did not run against a live system.',
    ],
    [
      'live beside unsaid',
      ['live', undefined],
      'Some tests in b don’t say what they ran against.',
    ],
    [
      'mocked beside unsaid',
      ['mocked', undefined],
      'Some tests in ts-engine did not run against a live system. Some tests in b don’t say what they ran against.',
    ],
  ])('%s', (_what, [a, b], sentence) => {
    expect(text({ runs: [against(a), against(b, { suite: 'b' })] })).toContain(
      sentence,
    );
  });

  it('adds no caveat when everything ran live', () => {
    const said = text({
      runs: [against('live'), against('live', { suite: 'b' })],
    });
    expect(said).not.toMatch(/None|Some tests/);
  });
});

describe('who it cannot speak for', () => {
  it('says once that nothing has reported', () => {
    const said = live(verdict({ suites: declare('a') }));
    expect(said).toContain('No suite has reported a run.');
    expect(said).not.toContain('No current result from');
  });

  it('names every suite without a current result', () => {
    expect(
      live(
        verdict({
          suites: declare('ts-engine', 'a', 'b'),
          runs: [runRecord()],
        }),
      ),
    ).toContain('No current result from a and b.');
  });

  it('shortens a long list, but never to "1 more"', () => {
    expect(list(['a', 'b', 'c', 'd', 'e'], 3)).toBe('a, b, c and 2 more');
    expect(list(['a', 'b', 'c', 'd'], 3)).toBe('a, b, c and d');
  });
});

describe('the picker card, from the trimmed feed', () => {
  const mixed = () => {
    const record: any = failed({
      results: [
        result({ title: 'a', status: 'failed' }),
        result({ title: 'b' }),
        result({ title: 'c' }),
        result({ title: 'd', status: 'skipped' }),
      ],
      totals: { passed: 2, failed: 1, skipped: 1, total: 4 },
    });
    record.results[1].ran_against = 'live';
    record.results[2].ran_against = 'mocked';
    return record;
  };
  it.each([
    ['per-test labels', { runs: [mixed()] }],
    [
      'a quarantined failure',
      { runs: [failed()], register: [registerRow({ title: result().title })] },
    ],
    ['two scopes', { runs: [failed(), runRecord({ scope: OTHER })] }],
    [
      'a second scope only the register has',
      { runs: [failed()], register: [registerRow({ scope: OTHER })] },
    ],
    ['a failed test the totals miss', { runs: [missed()] }],
    [
      'two failures with one label, the first quarantined',
      {
        runs: [
          runRecord({
            status: 'failed',
            results: ['a', 'b'].map((title) =>
              result({ title, status: 'failed' }),
            ),
          }),
        ],
        register: [registerRow({ title: 'a' })],
      },
    ],
    [
      'an undeclared suite that first reported in an old run',
      {
        runs: [
          runRecord({ suite: 'a', id: 'old', finished: iso(NOW - 3 * DAY) }),
          ...['b', 'c', 'd', 'e', 'a'].map((suite) => failed({ suite })),
        ],
      },
    ],
    ['no per-test results', { runs: [runRecord({ results: null })] }],
    ['a missing part', { suites: declare('z'), runs: [half()] }],
  ])('%s: the same answer as the page', (_what, over) => {
    const feed: any = siteFeed(over);
    const trimmed = trimFeed(feed);
    expect(verdictOf(trimmed, NOW)).toEqual(verdictOf(feed, NOW));
  });

  it('keeps only the tests the verdict reads', () => {
    const [run] = trimFeed(siteFeed({ runs: [mixed()] }) as any).runs;
    expect(run.results!.map((t) => t.title)).toEqual(['a', 'b', 'c']);
  });
});
