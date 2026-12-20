// A CSV file to cases and back (#1884, spec criteria 7-11).
import { describe, expect, it } from 'vitest';
import type { Case } from '../lib/site-kit/case-review/review.d.mts';
import {
  MAX_CASES,
  readCases,
  writeCases,
} from '../lib/site-kit/case-review/cases.js';
import { reviewCases } from '../lib/site-kit/case-review/review.js';

const titles = (text: string, choices = {}) =>
  readCases(text, choices).cases?.map((c) => c.title);

describe('one row per step', () => {
  it.each([
    ['a blank title', 'Title,Step\nA,one\n,two\nB,one'],
    ['a repeated title', 'Title,Step\nA,one\nA,two\nB,one'],
    ['a repeated ID', 'ID,Title,Step\n1,A,one\n1,A,two\n2,B,one'],
    ['a title row', 'Title,Step No,Action\nA,,\n,1,one\n,2,two\nB,1,one'],
  ])('is guessed from %s', (_, text) => {
    const read = readCases(text);
    expect(read.layout).toBe('steps');
    expect(read.cases?.map((c) => [c.title, c.steps.length])).toEqual([
      ['A', 2],
      ['B', 1],
    ]);
  });

  it('starts a case where the number goes back to 1', () => {
    const text = 'Title,Step No,Action\nA,1,x\nA,2,y\nA,1,x\nA,2,y';
    expect(titles(text)).toEqual(['A', 'A']);
  });

  it('keeps a case together when its steps count from 0', () => {
    const text = 'Title,Step No,Action\nA,0,x\nA,1,y\nB,0,x';
    expect(titles(text)).toEqual(['A', 'B']);
  });

  it('starts a case at a new ID, even under the same title', () => {
    expect(titles('ID,Title,Step\n1,A,x\n1,A,y\n2,A,x')).toEqual(['A', 'A']);
  });

  it('takes a whole-case result from any of its rows', () => {
    const { cases } = readCases(
      'Title,Step,Case expected result\nA,one,\n,two,Paid',
    );
    expect(cases?.[0].expected).toBe('Paid');
  });

  it('lists a row that belongs to no case, with its number', () => {
    const read = readCases('Title,Step\n,lost\nA,one\n,two');
    expect(read.unread).toEqual([
      { row: 2, reason: 'No title or ID, and no case above.' },
    ]);
  });
});

describe('one row per case', () => {
  it('is guessed when titles are new on every row', () => {
    const read = readCases('Title,Steps\nA,one\nB,two');
    expect(read.layout).toBe('cases');
  });

  it('is guessed for repeated titles whose cells hold several steps', () => {
    const read = readCases('Title,Steps\nA,"1. x\n2. y"\nA,"1. x\n2. y"');
    expect(read.layout).toBe('cases');
    expect(reviewCases(read.cases ?? []).advice.map((a) => a.rule)).toContain(
      'same-case',
    );
  });

  it('pairs steps and results when the counts match', () => {
    const { cases } = readCases(
      'Title,Steps,Expected\nA,"1. x\n2. y","1. p\n2. q"',
    );
    expect(cases?.[0].steps).toEqual([
      { action: 'x', expected: 'p' },
      { action: 'y', expected: 'q' },
    ]);
  });

  it('reads the result as the whole case when the counts differ', () => {
    const { cases } = readCases('Title,Steps,Expected\nA,"1. x\n2. y",Paid');
    expect(cases?.[0]).toMatchObject({
      expected: 'Paid',
      steps: [{ expected: '' }, { expected: '' }],
    });
  });

  it('lists a row with no title, ID or steps', () => {
    const read = readCases('Title,Steps,Notes\nA,x,\n,,hello');
    expect(read.unread).toEqual([{ row: 3, reason: 'No title, ID or steps.' }]);
  });
});

describe('either layout', () => {
  it('gives the same advice for the same cases', () => {
    const steps = readCases(
      'Title,Step No,Action,Expected\nA,1,x,\nA,2,y,TBD\nB,1,z,Paid\nC,1,x,\nC,2,,Paid\nB,1,z,Paid',
    );
    const cases = readCases(
      'Title,Steps,Expected\nA,"1. x\n2. y","1.\n2. TBD"\nB,z,Paid\nC,"1. x\n2.","1.\n2. Paid"\nB,z,Paid',
    );
    const advice = (read: typeof steps) =>
      reviewCases((read.cases ?? []).map((c) => ({ ...c, row: undefined })));
    expect([steps.layout, cases.layout]).toEqual(['steps', 'cases']);
    expect(advice(steps).advice).toHaveLength(3);
    expect(advice(cases)).toEqual(advice(steps));
  });

  it.each(['steps', 'cases'])('accounts for every row as %s', (layout) => {
    const text = 'Title,Step\n,lost\n\nA,one\n,two\n , \nB,\n';
    const read = readCases(text, { layout });
    expect(read.rows).toBe(6);
    expect(read.blankRows).toBe(2);
    expect(read.rowsInCases! + read.unread!.length + read.blankRows!).toBe(
      read.rows,
    );
  });

  it('numbers rows as a spreadsheet does, around cells with line breaks', () => {
    const { cases } = readCases('Title,Steps\nA,"1. x\n2. y"\n\nB,z');
    expect(cases?.map((c) => c.row)).toEqual([2, 4]);
  });
});

describe('a file that cannot be read', () => {
  it.each([
    ['', 'This file is empty.'],
    ['\n , \n', 'This file is empty.'],
    ['Title,Steps\n', 'This file has a header row and nothing under it.'],
    [
      'PK\u0003\u0004xx',
      'This looks like an Excel file. Save it as CSV first.',
    ],
    [
      '\u00D0\u00CF\u0011\u00E0x',
      'This looks like an Excel file. Save it as CSV first.',
    ],
    ['Title,Steps\nA,"x', 'A quote that opens on row 2 never closes.'],
    [
      `Title,Steps\n${'A,x\n'.repeat(MAX_CASES + 1)}`,
      'This file has 5001 cases, and the limit is 5000.',
    ],
  ])('%#: says why, and that nothing was reviewed', (text, why) => {
    expect(readCases(text, { layout: 'cases' })).toEqual({
      problem: `${why} Nothing was reviewed.`,
    });
  });

  it('asks for a column it could not find, and takes the answer', () => {
    const text = 'What,Steps\nA,x';
    expect(readCases(text)).toMatchObject({ missing: ['title'] });
    expect(titles(text, { columns: { title: 0 } })).toEqual(['A']);
  });

  it('knows a file with no expected results at all', () => {
    expect(readCases('Title,Steps\nA,x').withoutExpected).toBe(true);
    for (const column of ['Expected', 'Case expected result'])
      expect(readCases(`Title,Steps,${column}\nA,x,`).withoutExpected).toBe(
        false,
      );
  });
});

describe('writeCases', () => {
  const step = (action: string, expected = '') => ({ action, expected });
  const CASES: Case[] = [
    { id: '7', title: 'Pay', steps: [step('Open'), step('Pay', 'Paid')] },
    {
      title: 'Pay',
      steps: [step('=1+1', '-5')],
      expected: 'Receipt\nshows',
    },
    { title: 'Pay', steps: [] },
    { title: 'Pay', steps: [], expected: 'Paid' },
    { title: '', steps: [step('No title')] },
    { title: '', steps: [step('No title'), step(''), step('', "'=x")] },
    { title: 'Pay', steps: [step('a, "b"')] },
  ];
  const full = (c: Case) => ({
    id: c.id ?? '',
    title: c.title,
    steps: c.steps,
    expected: c.expected ?? '',
  });

  it('is read back as the same cases with the same advice', () => {
    const { cases = [], unread } = readCases(writeCases(CASES));
    expect(unread).toEqual([]);
    expect(cases.map(full)).toEqual(CASES.map(full));
    expect(reviewCases(cases.map(full))).toEqual(reviewCases(CASES));
  });
});
