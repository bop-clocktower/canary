// Which column holds what, and the items in one cell (#1884, phase 2).
import { describe, expect, it } from 'vitest';
import {
  guessColumns,
  splitItems,
} from '../lib/site-kit/case-review/columns.js';
import { expectScaling } from './site-kit-scaling.js';

describe('guessColumns', () => {
  it.each([
    [
      ['Key', 'Summary', 'Steps', 'Expected Result'],
      [0, 1, 2, -1, 3],
    ],
    [
      ['Test Case', 'Step', 'Expected'],
      [-1, 0, 1, -1, 2],
    ],
    [
      ['ID', 'Title', 'Step', 'Action', 'Expected result'],
      [0, 1, 3, 2, 4],
    ],
    [
      ['Name', 'Step No.', 'Test_Steps'],
      [-1, 0, 2, 1, -1],
    ],
    [
      ['Owner', 'Notes'],
      [-1, -1, -1, -1, -1],
    ],
    [
      ['ID', 'Title', 'Test Step', 'Step Action', 'Step Expected'],
      [0, 1, 3, 2, 4],
    ],
    [
      ['ＴＩＴＬＥ', 'Test Steps:', 'Expected outcome'],
      [-1, 0, 1, -1, 2],
    ],
  ])('%j', (headers, [id, title, steps, number, expected]) => {
    expect(guessColumns(headers)).toMatchObject({
      id,
      title,
      steps,
      number,
      expected,
    });
  });

  // A growth ratio, not a wall-clock bound (#2063).
  it('reads a long run of dots in a header in linear time', () => {
    expectScaling((m) => {
      const headers = [`a${'.'.repeat(5_000 * m)}b`];
      return () => guessColumns(headers);
    });
  });
});

describe('splitItems', () => {
  it.each([
    ['1. Open\n2. Pay', ['Open', 'Pay']],
    ['1) Open\r\n2) Pay', ['Open', 'Pay']],
    ['1.Open\n2.Pay', ['Open', 'Pay']],
    ['1. Open 2. Pay', ['Open', 'Pay']],
    ['1. Open\nthe cart\n2. Pay', ['Open\nthe cart', 'Pay']],
    ['1. Open version 2. Then\n2. Pay', ['Open version 2. Then', 'Pay']],
    ['1.\n2. Receipt shows', ['', 'Receipt shows']],
    ['Open\n\nPay', ['Open', 'Pay']],
    ['Note\n1. Open\n2. Pay', ['Note', '1. Open', '2. Pay']],
    ['1. Open\n3. Pay', ['Open', 'Pay']],
    ['1. Open\n1. Pay\n1. Close', ['Open', 'Pay', 'Close']],
    ['1. Wait\nfor it\n3. items\n2. Pay', ['Wait\nfor it\n3. items', 'Pay']],
    ['- Open\n• Pay\n* Close', ['Open', 'Pay', 'Close']],
    ['Step 1: Open\nStep 2 - Pay', ['Open', 'Pay']],
    ['-5 shows', ['-5 shows']],
    ['Wait 1.5 seconds', ['Wait 1.5 seconds']],
    ['Open order 7. Pay', ['Open order 7. Pay']],
    ['  ', []],
  ])('%j -> %j', (cell, items) => {
    expect(splitItems(cell)).toEqual(items);
  });
});
