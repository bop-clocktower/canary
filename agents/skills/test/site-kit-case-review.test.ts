// Advice on manual test cases (#1884, spec criteria 1-5).
import { describe, expect, it } from 'vitest';
import type {
  Case,
  reviewCases as Published,
} from '../lib/site-kit/case-review/review.d.mts';
import { reviewCases as review } from '../lib/site-kit/case-review/review.js';

// Typechecks only while the published types match the code.
const reviewCases: typeof Published = review;

type Pair = string | [string, string];
const make = (title: string, steps: Pair[], expected?: string): Case => ({
  title,
  expected,
  steps: steps.map((s) =>
    typeof s === 'string' ? { action: s } : { action: s[0], expected: s[1] },
  ),
});
const notes = (c: Case, options = {}) =>
  reviewCases([c], options).advice.map(({ rule, step }) => [rule, step]);
const said = (...cases: Case[]) =>
  reviewCases(cases).advice.map((a) => a.message);

const REFUNDED = 'Order status changes to Refunded';

describe('steps', () => {
  it.each([
    ['no steps', []],
    ['only blank steps', [['', ' ']]],
  ] as [string, Pair[]][])('%s gets one note', (_, steps) => {
    expect(notes(make('Refund', steps))).toEqual([['no-steps', undefined]]);
  });

  it('names a step with a result and no action', () => {
    const c = make('Refund', ['Open', ['', 'Order shows'], ['Pay', REFUNDED]]);
    expect(notes(c)).toEqual([['blank-step', 2]]);
    expect(said(c)).toEqual(['Step 2 has an expected result but no action.']);
  });
});

describe('a row that holds only a placeholder', () => {
  it.each(['N/A', '-'])('reads %j as a blank row', (nothing) => {
    const end: Pair = ['Pay', REFUNDED];
    expect(notes(make('R', ['Open', ['', nothing], end]))).toEqual([]);
    expect(notes(make('R', ['Open', end, ['', nothing]]))).toEqual([]);
    expect(notes(make('R', [['', nothing]]))).toEqual([
      ['no-steps', undefined],
    ]);
  });
});

describe('the final expected result', () => {
  it.each([
    ['blank setup steps', make('R', ['Open', ['Refund', REFUNDED]])],
    ['a result for the whole case', make('R', ['Open', 'Refund'], REFUNDED)],
    [
      'N/A on a setup step',
      make('R', [
        ['Open', 'N/A'],
        ['Refund', REFUNDED],
      ]),
    ],
    ['a trailing blank step', make('R', [['Refund', REFUNDED], ''])],
  ])('is satisfied by %s', (_, c) => expect(notes(c)).toEqual([]));

  it('is missing when the last step is blank, whatever came before', () => {
    const c = make('R', [['Open', 'Order shows'], 'Refund']);
    expect(notes(c)).toEqual([['no-final-expected', 2]]);
    expect(said(c)).toEqual(['Ends without saying what should happen.']);
  });

  it('belongs to the last row, even one with no action', () => {
    expect(notes(make('R', ['Open', ['', REFUNDED]]))).toEqual([
      ['blank-step', 2],
    ]);
  });

  it('is not asked for when the source had no such column', () => {
    const c = make('R', ['Open', 'Refund']);
    expect(notes(c, { withoutExpected: true })).toEqual([]);
  });
});

describe('filler', () => {
  it.each(['TBD', 'works', '-', 'N/A'])(
    '%j on the last step gets one note, not two',
    (result) => {
      const c = make('R', ['Open', ['Refund', result]]);
      expect(notes(c)).toEqual([['filler-expected', 2]]);
      expect(said(c)).toEqual([
        `Step 2: "${result}" doesn't say what to look for.`,
      ]);
    },
  );

  it('is noted on a setup step when it marks unfinished work', () => {
    const c = make('R', [
      ['Open', 'TBD'],
      ['Refund', REFUNDED],
    ]);
    expect(notes(c)).toEqual([['filler-expected', 1]]);
  });

  it('is noted once when both the step and the case say N/A', () => {
    expect(notes(make('R', [['Refund', 'n/a']], 'N/A'))).toEqual([
      ['filler-expected', 1],
    ]);
  });

  it.each([
    ['Select None', 'None'],
    ['Select N/A', 'N/A'],
    ['Press -', '-'],
  ])('%j -> %j gets one note at the end, none before', (action, result) => {
    expect(said(make('R', [[action, result]]))).toEqual([
      `Step 1: "${result}" doesn't say what to look for.`,
    ]);
    expect(
      notes(
        make('R', [
          [action, result],
          ['Pay', REFUNDED],
        ]),
      ),
    ).toEqual([]);
  });

  it('is noted on a whole-case N/A when no step says more', () => {
    expect(said(make('R', ['Refund'], 'N/A'))).toEqual([
      'Expected result: "N/A" doesn\'t say what to look for.',
    ]);
    expect(notes(make('R', [['Refund', REFUNDED]], 'N/A'))).toEqual([]);
  });

  it('is noted on the whole case as well as missing steps', () => {
    expect(notes(make('R', [], 'TBD'))).toEqual([
      ['no-steps', undefined],
      ['filler-expected', undefined],
    ]);
  });

  it('is noted on a result for the whole case', () => {
    expect(said(make('R', ['Refund'], 'works'))).toEqual([
      'Expected result: "works" doesn\'t say what to look for.',
    ]);
  });

  it('includes a result that only repeats the step', () => {
    expect(said(make('R', [['Click Save', 'Save is clicked']]))).toEqual([
      'Step 1: "Save is clicked" only repeats the step. Say what the tester should see.',
    ]);
  });
});

const login = (who: string, row?: number) => ({
  ...make(`Log in as ${who}`, [
    'Open the login page',
    `Enter the ${who} name and password`,
    ['Click Log in', 'The dashboard shows'],
  ]),
  row,
});

describe('duplicates', () => {
  it('names the row of the same case', () => {
    const c = { ...make('Refund', [['Refund', REFUNDED]]), row: 14 };
    expect(said(c, { ...c, title: 'refund.', row: 20 })).toEqual([
      'Same as row 14.',
    ]);
  });

  it('calls a case without a row by its position', () => {
    const c = make('Refund', [['Refund', REFUNDED]]);
    const blank = { ...c, row: null } as unknown as Case;
    expect(said(blank, c)).toEqual(['Same as case 1.']);
  });

  it('ignores blank rows when it compares cases', () => {
    const end: Pair = ['Pay', REFUNDED];
    expect(
      said(
        make('R', ['Open', end]),
        make('R', ['', 'Open', ['', ''], end, ['', '-']]),
      ),
    ).toEqual(['Same as case 1.']);
  });

  it('compares the result for the whole case', () => {
    expect(
      said(
        make('R', ['Pay'], 'Receipt shows'),
        make('R', ['Pay'], 'Error shows'),
      ),
    ).toEqual(['Same title as case 1. Only difference: receipt / error.']);
  });

  it.each([
    [
      'in another place',
      make('R', [['Pay', REFUNDED]]),
      make('R', ['Pay'], REFUNDED),
    ],
    [
      'split over two steps',
      make('R', [['Open cart and pay', REFUNDED]]),
      make('R', ['Open cart', ['and pay', REFUNDED]]),
    ],
  ])('does not say the order differs when text is %s', (_, a, b) => {
    expect(said(a, b)).toEqual([
      'Same title as case 1. Same words, laid out differently.',
    ]);
  });

  it('says when only small words or endings differ', () => {
    expect(
      said(
        make('R', [['Open the order', REFUNDED]]),
        make('R', [['Open orders', REFUNDED]]),
      ),
    ).toEqual(['Same title as case 1. Only small wording differences.']);
  });

  it('says nothing for a side with no words of its own', () => {
    expect(
      said(
        make('R', [['Open', REFUNDED]]),
        make('R', [['Open twice', REFUNDED]]),
      ),
    ).toEqual(['Same title as case 1. Only difference: nothing / twice.']);
  });

  it('gives each later case its own differences', () => {
    const [a] = reviewCases(
      ['admin', 'viewer', 'editor'].map((who) =>
        make('R', [[`Open ${who}`, REFUNDED]]),
      ),
    ).advice;
    expect(a.differs).toEqual([
      { first: ['admin'], other: ['viewer'] },
      { first: ['admin'], other: ['editor'] },
    ]);
  });

  it('says what differs when the titles match', () => {
    const [a] = reviewCases([
      make('Refund', [['Open admin', REFUNDED]]),
      make('Refund', [['Open viewer', REFUNDED]]),
    ]).advice;
    expect(a.message).toBe(
      'Same title as case 1. Only difference: admin / viewer.',
    );
    expect(a.differs).toEqual([{ first: ['admin'], other: ['viewer'] }]);
  });

  it('lists at most five words a side', () => {
    const [a] = said(
      make('Refund', [['one two three four five six seven', REFUNDED]]),
      make('Refund', [['eight', REFUNDED]]),
    );
    expect(a).toContain(
      'Differences: one, two, three, four, five and 2 more / eight.',
    );
  });

  it('says when only the order differs', () => {
    expect(
      said(
        make('R', ['Save', 'Close', ['Refund', REFUNDED]]),
        make('R', ['Close', 'Save', ['Refund', REFUNDED]]),
      ),
    ).toEqual(['Same title as case 1. Same words in a different order.']);
  });

  it('gives a group of eleven one note', () => {
    const cases = Array.from({ length: 11 }, (_, i) =>
      make('Refund', [[`Open order ${i}`, REFUNDED]]),
    );
    const { advice } = reviewCases(cases);
    expect(advice).toHaveLength(1);
    expect(advice[0].cases).toHaveLength(11);
    expect(advice[0].message).toBe(
      'Case 2, case 3, case 4, case 5, case 6 and 5 more have the same title as case 1.',
    );
  });
});

describe('reviewCases', () => {
  it('counts what it read, and returns nothing for nothing', () => {
    expect(reviewCases([])).toEqual({ reviewed: 0, advice: [] });
    expect(reviewCases([login('admin')])).toEqual({
      reviewed: 1,
      advice: [],
    });
  });

  it('reads whatever it is given without throwing', () => {
    const junk = [null, {}, { title: 4, steps: 'x' }, { steps: [null] }];
    const { reviewed, advice } = reviewCases(junk as unknown as Case[]);
    expect(reviewed).toBe(4);
    expect(advice.map((a) => a.rule)).toEqual(Array(4).fill('no-steps'));
  });

  it('orders advice by case, then by step', () => {
    const { advice } = reviewCases([
      make('A', [['', 'TBD'], 'Refund']),
      make('B', []),
      make('A', ['Refund']),
    ]);
    expect(advice.map((a) => [a.rule, a.cases, a.step])).toEqual([
      ['blank-step', [0], 1],
      ['filler-expected', [0], 1],
      ['no-final-expected', [0], 2],
      ['no-steps', [1], undefined],
      ['no-final-expected', [2], 1],
      ['same-title', [0, 2], undefined],
    ]);
  });
});
