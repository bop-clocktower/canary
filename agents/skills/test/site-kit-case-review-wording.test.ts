// How case review reads text (#1884): tidying, filler and word sets.
import { describe, expect, it } from 'vitest';
import {
  isFiller,
  isNothing,
  repeatsAction,
  tidy,
  wordSet,
} from '../lib/site-kit/case-review/wording.js';
import { expectScaling } from './site-kit-scaling.js';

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

  // Matching each start of the run in turn made 100k dots take over 20 seconds.
  // Asserted as a growth ratio, not a wall-clock bound (#2063).
  it('reads a long run of punctuation in linear time', () => {
    expectScaling((m) => {
      const long = `a${'.'.repeat(5_000 * m)}b`;
      expect(tidy(long)).toBe(long);
      return () => tidy(long);
    });
  });
});

describe('isFiller', () => {
  it.each([
    'works',
    'Works as expected.',
    'as expected',
    'works fine',
    'OK',
    'okay',
    'pass',
    'passes',
    'passed',
    'success',
    'successful',
    'fine',
    'good',
    'correct',
    'done',
    'yes',
    'TBD',
    'tbc',
    'todo',
    'Same as above',
    'see above',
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

  it.each([
    ['entry entries'],
    ['stop stopped stopping'],
    ['save saves saved saving'],
    ['note notes noted'],
    ['press presses pressed'],
    ['proceed proceeds'],
  ])('reads %j as one word', (forms) => {
    expect(wordSet(forms).size).toBe(1);
  });

  it.each([
    ['not', 'note'],
    ['not', 'notes'],
    ['not', 'noted'],
    ['on', 'one'],
    ['need', 'ne'],
    ['bed', 'bing'],
  ])('keeps %s apart from %s', (a, b) => {
    expect(wordSet(a, b).size).toBe(2);
  });

  it('keeps on and off apart', () => {
    expect([...wordSet('Turn on').values()]).toContain('on');
  });
});

describe('repeatsAction', () => {
  it.each([
    ['Click Save', 'Save is clicked'],
    ['Type the code', 'Code typed'],
    ['Press Enter', 'Enter is pressed'],
    ['Tap Save', 'Save tapped'],
    ['Enter the code', 'Code entered'],
    ['Click Save', 'Click Save'],
  ])('%j -> %j adds nothing', (action, expected) =>
    expect(repeatsAction(action, expected)).toBe(true),
  );

  it.each([
    ['Open the login page', 'Login page opens'],
    // A tester can see each of these happen.
    ['Click Close dialog', 'Dialog closes'],
    ['Tap Pause', 'Paused'],
    ['Enter 5 in the Quantity field', 'Quantity is 5'],
    ['Select Blue', 'Blue is selected'],
    ['Click Save', 'Save is not clicked'],
    ['Click Delete note', 'Note is not deleted'],
    ['Click Save', 'The saved order shows'],
    ['Click Save', ''],
    ['', 'Save is clicked'],
  ])('%j -> %j is left alone', (action, expected) =>
    expect(repeatsAction(action, expected)).toBe(false),
  );
});
