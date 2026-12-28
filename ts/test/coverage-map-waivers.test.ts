import { describe, expect, it } from 'vitest';

import {
  readWaivers,
  readWindow,
  waiverErrors,
  windows,
  type Waiver,
} from '../src/coverage-map/inputs/waivers.js';
import type { Journey } from '../src/coverage-map/types.js';

const ISSUE = 'https://github.com/acme/app/issues/123';
const W: Waiver = {
  journey: 'admin-member-lookup',
  depth: 'ui_e2e',
  reason: 'Staff login needs an SSO broker not yet in test',
  issue: ISSUE,
};

function read<T>(
  fn: (v: unknown, rel: string, errors: string[]) => T,
  v: unknown,
) {
  const errors: string[] = [];
  return { value: fn(v, 'cov.json', errors), errors };
}

describe('readWaivers (criterion 7)', () => {
  it('reads a waiver with journey, depth, reason and issue', () => {
    expect(read(readWaivers, [W])).toEqual({ value: [W], errors: [] });
    expect(read(readWaivers, undefined)).toEqual({ value: [], errors: [] });
  });

  it('fails validation when a waiver lacks reason or issue', () => {
    expect(read(readWaivers, [{ journey: 'a', depth: 'unit' }])).toEqual({
      value: [],
      errors: ['cov.json: waivers[0]: "reason", "issue" required'],
    });
    expect(read(readWaivers, [{ ...W, issue: ' ' }]).errors).toEqual([
      'cov.json: waivers[0]: "issue" required',
    ]);
  });

  it('names a depth that is not one of the six', () => {
    expect(read(readWaivers, [{ ...W, depth: 'e2e' }]).errors).toEqual([
      'cov.json: waivers[0]: "depth" must be one of unit, api, ui_e2e, manual, perf, a11y',
    ]);
    expect(read(readWaivers, {}).errors).toEqual([
      'cov.json: "waivers" must be an array',
    ]);
  });
});

describe('readWindow', () => {
  it('reads days per depth; the rest default to 14', () => {
    const r = read(readWindow, { manual: '30d' });
    expect(r).toEqual({ value: { manual: 30 }, errors: [] });
    expect(windows(r.value)).toEqual({
      unit: 14,
      api: 14,
      ui_e2e: 14,
      manual: 30,
      perf: 14,
      a11y: 14,
    });
  });

  it.each([['0d'], ['30'], ['2w'], [30], ['30000d']])('rejects %j', (v) => {
    expect(read(readWindow, { unit: v }).errors).toEqual([
      'cov.json: window.unit: must be "<days>d" with 1 to 9999 days, e.g. "30d"',
    ]);
  });

  it('rejects a key that is not a depth, and a window that is not an object', () => {
    expect(read(readWindow, { e2e: '7d' }).errors).toEqual([
      'cov.json: window.e2e: not a depth (unit, api, ui_e2e, manual, perf, a11y)',
    ]);
    expect(read(readWindow, ['7d']).errors).toEqual([
      'cov.json: "window" must be an object of depth to days, e.g. { "manual": "30d" }',
    ]);
  });
});

describe('waiverErrors', () => {
  const journey = (id: string, over: Partial<Journey> = {}): Journey => ({
    id,
    name: id,
    ui: true,
    deployables: [],
    paths: [],
    sources: ['manifest'],
    template: null,
    undeclared: false,
    excluded: null,
    ...over,
  });
  const journeys = [
    journey('admin-member-lookup'),
    journey('feed-ingest', { ui: false }),
    journey('points-history', {
      excluded: { reason: 'Not shown', issue: ISSUE },
    }),
  ];

  it('accepts a waiver on an applicable cell', () => {
    expect(waiverErrors([W], journeys, 'cov.json')).toEqual([]);
  });

  it('names a waiver on no journey, an na cell, an excluded journey or a repeat', () => {
    expect(
      waiverErrors(
        [
          { ...W, journey: 'nope' },
          { ...W, journey: 'feed-ingest' },
          { ...W, journey: 'points-history' },
          W,
          W,
        ],
        journeys,
        'cov.json',
      ),
    ).toEqual([
      'cov.json: waivers[0] (nope ui_e2e): names no journey',
      'cov.json: waivers[1] (feed-ingest ui_e2e): ui_e2e is na for a journey declared "ui": false; remove the waiver',
      'cov.json: waivers[2] (points-history ui_e2e): the journey is excluded (notApplicable); a waiver cannot apply',
      'cov.json: waivers[4] (admin-member-lookup ui_e2e): a second waiver for the same cell',
    ]);
  });
});
