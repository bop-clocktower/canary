import { describe, expect, it } from 'vitest';
import { labelOf, ownLabel } from '../src/core/ran-against.js';

describe('labelOf: the weaker label wins', () => {
  it.each([
    ['live', undefined, { ranAgainst: 'live' }],
    [undefined, 'live', { ranAgainst: 'live' }],
    ['mocked', 'live', { ranAgainst: 'mocked' }],
    ['live', 'mocked', { ranAgainst: 'mocked' }],
    ['live', 'fake-backend', { ranAgainst: 'fake-backend' }],
    [undefined, undefined, {}],
    [null, undefined, {}],
    ['live', null, { badLabel: true }],
    ['live', 'staging', { badLabel: true }],
    ['prod', undefined, { badLabel: true }],
    ['prod', 'live', { badLabel: true }],
  ])('run %s, test %s', (run, own, want) => {
    expect(labelOf(run, own)).toEqual(want);
  });
});

describe('ownLabel: every annotation on one test', () => {
  it.each([
    [[], undefined],
    [['live'], 'live'],
    [['live', 'mocked'], 'mocked'],
    [['live', 'nope'], null],
    [[undefined], null],
  ])('%j', (values, want) => {
    expect(ownLabel(values)).toBe(want);
  });
});
