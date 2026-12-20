// How case review reads text (#1884): tidying, filler and word sets.
import { describe, expect, it } from 'vitest';
import {
  isFiller,
  isNothing,
  repeatsAction,
  tidy,
  wordSet,
} from '../lib/site-kit/case-review/wording.js';

describe('tidy', () => {
  it.each([
    ['Refund  an ORDER.', 'refund an order'],
    ['“Save” (twice)!', 'save twice'],
    ['ＯＫ', 'ok'],
    [undefined, ''],
    [42, ''],
  ])('%j reads as %j', (raw, read) => {
    expect(tidy(raw)).toBe(read);
  });

  it.each([
    ['-5', '5'],
    ['<10', '10'],
    ['1.5', '15'],
    ['.5', '5'],
    ['50%', '50'],
  ])('keeps %j apart from %j', (a, b) => {
    expect(tidy(a)).not.toBe(tidy(b));
  });
});

describe('isFiller', () => {
  it.each([
    'works',
    'Works as expected.',
    'OK',
    'TBD',
    'Same as above',
    'todo',
  ])('flags %j', (said) => expect(isFiller(said)).toBe(true));

  it.each([
    'Page works offline and shows saved orders',
    'Success message appears',
    'Order status changes to Refunded',
    '',
  ])('leaves %j alone', (said) => expect(isFiller(said)).toBe(false));
});

describe('isNothing', () => {
  it.each(['N/A', 'n/a.', 'None', '-', '—', '???'])('%j says nothing', (said) =>
    expect(isNothing(said)).toBe(true),
  );

  it.each(['', '0', 'None of the orders show', '注文'])(
    '%j is not a placeholder',
    (said) => expect(isNothing(said)).toBe(false),
  );
});

describe('wordSet', () => {
  it('reads click, clicks and clicked as one word', () => {
    expect([...wordSet('click clicks clicked clicking').values()]).toEqual([
      'click',
    ]);
  });

  it('keeps numbers and negations, and drops small words', () => {
    expect([...wordSet('The order is not over 5').values()]).toEqual([
      'order',
      'not',
      'over',
      '5',
    ]);
  });

  it('keeps on and off apart', () => {
    expect([...wordSet('Turn on').values()]).toContain('on');
  });
});

describe('repeatsAction', () => {
  it.each([
    ['Click Save', 'Save is clicked'],
    ['Type the code', 'Code typed'],
  ])('%j -> %j adds nothing', (action, expected) =>
    expect(repeatsAction(action, expected)).toBe(true),
  );

  it.each([
    ['Open the login page', 'Login page opens'],
    ['Click Save', 'Save is not clicked'],
    ['Click Save', 'The saved order shows'],
    ['Click Save', ''],
    ['', 'Save is clicked'],
  ])('%j -> %j is left alone', (action, expected) =>
    expect(repeatsAction(action, expected)).toBe(false),
  );
});
