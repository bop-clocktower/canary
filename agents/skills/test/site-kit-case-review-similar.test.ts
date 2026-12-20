// Which cases are the same, or close enough to show together (#1884).
import { describe, expect, it } from 'vitest';
import {
  difference,
  findGroups,
  profile,
  reordered,
  resembles,
  score,
} from '../lib/site-kit/case-review/similar.js';

const step = (action: string, expected = '') => ({ action, expected });
const make = (title: string, steps = [step('')], expected = '') =>
  profile({ title, steps, expected });

describe('score', () => {
  it.each([
    ['red green', 'red green', 1],
    ['red green', 'red blue', 1 / 3],
    ['red', 'blue', 0],
    ['', '', 0],
  ])('%j against %j is %d', (a, b, want) => {
    expect(score(make(a).words, make(b).words)).toBeCloseTo(want);
  });
});

describe('resembles', () => {
  it('compares short cases by title only', () => {
    expect(resembles(make('Sort orders'), make('Orders sort'), 0.1)).toBe(
      false,
    );
    expect(resembles(make('Sort orders'), make('sort orders.'), 1)).toBe(true);
  });

  it('counts a score equal to the cutoff', () => {
    const [a, b] = [make('red green blue pink'), make('red green blue gold')];
    expect(resembles(a, b, 0.6)).toBe(true);
    expect(resembles(a, b, 0.61)).toBe(false);
  });

  it('does not match two untitled cases on their missing titles', () => {
    const a = make('', [step('Open orders')]);
    expect(resembles(a, make('', [step('Delete profile')]))).toBe(false);
  });
});

describe('findGroups', () => {
  it('groups exact repeats, and lets the first stand for them', () => {
    const groups = findGroups([
      make('Refund an order'),
      make('refund an order.'),
      make('Refund an order', [step('Open it')]),
    ]);
    expect(groups.same).toEqual([[0, 1]]);
    expect(groups.similar).toEqual([[0, 2]]);
  });

  it('never calls -5 and 5 the same case', () => {
    const groups = findGroups([make('Enter -5'), make('Enter 5')]);
    expect(groups).toEqual({ same: [], similar: [] });
  });

  it('does not chain: each case must match the first of its group', () => {
    const words = (from: number) =>
      Array.from({ length: 20 }, (_, i) => `w${from + i}`).join(' ');
    // 0~1 and 1~2 share 18 of 22 words; 0 and 2 share only 16 of 24.
    const groups = findGroups([make(words(0)), make(words(2)), make(words(4))]);
    expect(groups.similar).toEqual([[0, 1]]);
  });

  it('does not call two empty cases the same', () => {
    expect(findGroups([make(''), make('')]).same).toEqual([]);
  });
});

describe('difference and reordered', () => {
  it('names the words as they were written', () => {
    const [a, b] = [make('Log in as admins'), make('Log in as viewers')];
    expect(difference(a, b)).toEqual({
      first: ['admins'],
      other: ['viewers'],
    });
  });

  it('knows the same words in another order', () => {
    expect(reordered(make('Save then close'), make('Close then save'))).toBe(
      true,
    );
    expect(reordered(make('Save'), make('Saves'))).toBe(false);
  });
});
