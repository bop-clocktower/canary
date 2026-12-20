// Which cases repeat another, or share its title (#1884).
import { describe, expect, it } from 'vitest';
import {
  difference,
  findGroups,
  profile,
  reordered,
} from '../lib/site-kit/case-review/similar.js';

const step = (action: string, expected = '') => ({ action, expected });
const make = (title: string, steps = [step('')], expected = '') =>
  profile({ title, steps, expected });

describe('findGroups', () => {
  it('groups exact repeats, and lets the first stand for them', () => {
    const groups = findGroups([
      make('Refund an order'),
      make('refund an order.'),
      make('Refund an order', [step('Open it')]),
    ]);
    expect(groups).toEqual({ same: [[0, 1]], sameTitle: [[0, 2]] });
  });

  it('never calls -5 and 5 the same case or the same title', () => {
    expect(findGroups([make('Enter -5'), make('Enter 5')])).toEqual({
      same: [],
      sameTitle: [],
    });
  });

  it('does not group two cases on their missing titles', () => {
    const groups = findGroups([
      make('', [step('Open orders')]),
      make('', [step('Delete profile')]),
    ]);
    expect(groups).toEqual({ same: [], sameTitle: [] });
  });

  it('groups untitled cases that are the same in every step', () => {
    const c = make('', [step('Open orders')]);
    expect(findGroups([c, c]).same).toEqual([[0, 1]]);
  });

  it('does not call two empty cases the same', () => {
    expect(findGroups([make(''), make('')]).same).toEqual([]);
  });

  it('keeps apart cases whose text only lines up when joined', () => {
    const groups = findGroups([
      make('Pay', [step('Open', 'cart')]),
      make('Pay', [step('Open cart')]),
    ]);
    expect(groups.same).toEqual([]);
  });
});

describe('difference and reordered', () => {
  it('names the words as they were written', () => {
    const [a, b] = [make('Log in as admins'), make('Log in as viewers')];
    expect(difference(a, b)).toEqual({ first: ['admins'], other: ['viewers'] });
  });

  it('knows the same words in another order', () => {
    expect(reordered(make('Save then close'), make('Close then save'))).toBe(
      true,
    );
    expect(reordered(make('Save'), make('Saves'))).toBe(false);
  });
});
