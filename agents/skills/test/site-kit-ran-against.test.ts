// @vitest-environment happy-dom
// What a run ran against, beside its result on the site (ADR 0057).
import { describe, expect, it } from 'vitest';
import { RAN_AGAINST } from '../../../ts/src/core/ran-against.js';
import { STRONGEST_FIRST, labelsOf } from '../lib/site-kit/ran-against.js';
import { logicalRuns } from '../lib/site-kit/model.js';
import { PassRate } from '../lib/site-kit/panels/pass-rate.js';
import { PipelineHealth } from '../lib/site-kit/panels/pipeline-health.js';
import {
  DAY,
  iso,
  mount,
  NOW,
  result,
  runRecord,
  SCOPE,
  siteFeed,
} from './site-kit-helpers.js';

type Over = Parameters<typeof runRecord>[0];
/** A run record labelled `label`; undefined leaves the label out. */
const labelled = (label: string | null | undefined, over: Over = {}) => {
  const r = runRecord(over);
  if (label !== undefined) r.run.ran_against = label;
  return r;
};
const own = (ran_against: string | null) => result({ ran_against });

describe('labelsOf', () => {
  it('knows the labels the engine knows, in the same order', () => {
    expect(STRONGEST_FIRST).toEqual([...RAN_AGAINST]);
  });

  it.each([
    ['the run says so', 'live', null, ['live']],
    ['nobody said', undefined, null, ['unknown']],
    ['the run label is null', null, null, ['unknown']],
    ['the run label is not one of the three', 'prod', null, ['unknown']],
    ['no test ran', 'mocked', [], ['mocked']],
    ['its tests say nothing', 'live', [result()], ['live']],
    ['a test is weaker', 'live', [result(), own('mocked')], ['live', 'mocked']],
    ['a test is stronger', 'mocked', [own('live')], ['mocked']],
    ['only the tests say', undefined, [own('live')], ['live']],
    ['a test label was not valid', 'live', [own(null)], ['unknown']],
    [
      'only a skipped test is weaker',
      'live',
      [result(), result({ status: 'skipped', ran_against: 'mocked' })],
      ['live'],
    ],
    [
      'tests differ, strongest first and unknown last',
      undefined,
      [result(), own('mocked'), own('live')],
      ['live', 'mocked', 'unknown'],
    ],
  ])('when %s', (_why, run, results, expected) => {
    expect(labelsOf(labelled(run, { results }))).toEqual(expected);
  });
});

it('a sharded run has every label its shards have', () => {
  const shard = (index: number, label?: string) =>
    labelled(label, { id: `r-s${index}of2`, shard: { index, total: 2 } });
  const [[run]] = [...logicalRuns([shard(1, 'live'), shard(2)]).values()];
  expect(run.ranAgainst).toEqual(['live', 'unknown']);
});

describe('on the page', () => {
  const runs = [
    labelled('mocked', { id: 'new' }),
    labelled(undefined, { id: 'old', finished: iso(NOW - 2 * DAY) }),
  ];

  it('pipeline health says what the latest run ran against', () => {
    const root = mount(PipelineHealth, siteFeed({ runs }));
    expect(root.querySelector('.against')!.textContent).toBe(
      'ran against: mocked',
    );
  });

  it('pipeline health says nothing for a suite that never ran', () => {
    const suites = [{ scope: SCOPE, suite: 'e2e' }];
    const root = mount(PipelineHealth, siteFeed({ suites }));
    expect(root.querySelector('li')).not.toBeNull();
    expect(root.querySelector('.against')).toBeNull();
  });

  it('pass rate labels every run, and an older one without a label is unknown', () => {
    const root = mount(PassRate, siteFeed({ runs }));
    expect(
      [...root.querySelectorAll('li .against')].map((n) => n.textContent),
    ).toEqual(['ran against: mocked', 'ran against: unknown']);
  });
});
