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
    const first = readCases(
      'Title,Step,Case expected result\nA,one,Paid\n,two,',
    );
    expect(first.cases?.[0].expected).toBe('Paid');
  });

  it('lists a row that belongs to no case, with its number', () => {
    const read = readCases('Title,Step\n,lost\nA,one\n,two');
    expect(read.unread).toEqual([
      { row: 2, reason: 'No title or ID, and no case above.' },
    ]);
  });
});

// Found in review: each of these was misread with nothing to show for it.
describe('files from other tools', () => {
  const shape = (read: ReturnType<typeof readCases>) =>
    read.cases?.map((c) => [c.title, c.steps.map((s) => s.action)]);

  it('reads an Azure DevOps export', () => {
    const read = readCases(
      'ID,Work Item Type,Title,Test Step,Step Action,Step Expected,State\n' +
        '12,Test Case,Login,,,,Design\n,,,1,Open,Page shows,\n,,,2,Sign in,TBD,',
    );
    expect(read.withoutExpected).toBe(false);
    expect(shape(read)).toEqual([['Login', ['Open', 'Sign in']]]);
    expect(reviewCases(read.cases ?? []).advice).toHaveLength(1);
  });

  it('never takes a column of numbers for the steps', () => {
    const read = readCases('Title,Step,Description\nA,1,Open\n,2,Pay');
    expect(read).toMatchObject({ missing: ['steps'], columns: { number: 1 } });
    const chosen = { ...read.columns, steps: 2 };
    expect(
      shape(
        readCases('Title,Step,Description\nA,1,Open\n,2,Pay', {
          columns: chosen,
        }),
      ),
    ).toEqual([['A', ['Open', 'Pay']]]);
  });

  it.each(['No', '#'])('reads %j as the ID when it numbers the cases', (no) => {
    const read = readCases(
      `${no},Title,Steps\n1,Login,Open\n2,Login,Open\n3,Pay,Open`,
    );
    expect(read.cases?.map((c) => c.id)).toEqual(['1', '2', '3']);
    expect(read.layout).toBe('cases');
  });

  it('reads "No" as the step number when it starts again', () => {
    const read = readCases('No,Title,Step\n1,A,x\n2,A,y\n1,B,x');
    expect(shape(read)).toEqual([
      ['A', ['x', 'y']],
      ['B', ['x']],
    ]);
  });

  it('splits the steps of a single numbered case', () => {
    const read = readCases('No,Title,Steps\n1,Login,"1. Open\n2. Sign in"');
    expect(shape(read)).toEqual([['Login', ['Open', 'Sign in']]]);
  });

  it.each([
    ['a title row', 'A,,\n,1,x\n,2,y\nA,,\n,1,x\n,2,y', [2, 2]],
    ['a row with no number', 'A,1,x\nA,2,y\nA,,z\nA,1,x\nA,2,y', [3, 2]],
    ['a number like 1.0', 'A,1.0,x\nA,2.0,y\nA,1.0,x', [2, 1]],
  ])('keeps two cases apart around %s', (_, body, steps) => {
    const read = readCases(`Title,Step No,Action\n${body}`);
    expect(read.cases?.map((c) => c.steps.length)).toEqual(steps);
  });

  it('does not start a case at a number that only drops', () => {
    expect(titles('Title,Step No,Action\nA,1,x\nA,3,y\nA,2,z')).toEqual(['A']);
  });

  it('reads blank titles as more steps, even in cells of several lines', () => {
    const read = readCases('Title,Step\nA,"a\nb"\n,"c\nd"\nB,"e\nf"');
    expect(read.layout).toBe('steps');
    expect(titles('Title,Steps\nA,"1. a\n2. b"\n,"1. c\n2. d"')).toEqual([
      'A',
      '',
    ]);
  });

  it('goes by most cells, not one, when titles repeat', () => {
    const read = readCases('Title,Step\nA,"a\nb"\nA,c\nA,d\nB,e');
    expect(read.layout).toBe('steps');
  });

  it('goes by most cells, not all, when the same case is pasted twice', () => {
    const read = readCases('Title,Step\nA,"a\nb"\nA,"a\nb"\nB,c');
    expect(read.layout).toBe('cases');
  });

  it('reads a row with an ID but no title as its own case', () => {
    const read = readCases('ID,Title,Steps\n1,A,"a\nb"\n2,,"c\nd"');
    expect(read.cases?.map((c) => c.id)).toEqual(['1', '2']);
    expect(read.layout).toBe('cases');
  });

  it('never takes a column named for step numbers as the ID', () => {
    const read = readCases('Title,Step No,Action\nA,1,x\nB,2,y');
    expect(read.columns).toMatchObject({ id: -1, number: 1 });
  });

  it('reads a numbered case with no title at the top', () => {
    const read = readCases('Title,Step No,Action\n,1,x\n,2,y');
    expect(shape(read)).toEqual([['', ['x', 'y']]]);
  });

  it('keeps step 1.5 with step 1', () => {
    expect(titles('Title,Step No,Action\nA,1,x\nA,1.5,y')).toEqual(['A']);
  });

  it('reads title rows as headings, once each', () => {
    const body = 'A,,\nA,,\n,1,x\n,2,y\nA,,\n,1,x';
    expect(shape(readCases(`Title,Step No,Action\n${body}`))).toEqual([
      ['A', ['x', 'y']],
      ['A', ['x']],
    ]);
  });

  it('ignores spaces around an ID or title', () => {
    expect(titles('ID,Title,Step\nT1,A,x\nT1 ,A ,y')).toEqual(['A']);
  });

  it('finds the header under a title line, and lists what was above', () => {
    const read = readCases('Regression suite,,\n\nTitle,Steps,Expected\nA,x,y');
    expect(shape(read)).toEqual([['A', ['x']]]);
    expect(read.unread).toEqual([{ row: 1, reason: 'Above the header row.' }]);
    expect(read.cases?.[0].row).toBe(4);
    expect([read.rows, read.rowsInCases, read.blankRows]).toEqual([3, 1, 1]);
  });

  it('lists a row with text only in columns that are not read', () => {
    const read = readCases('Title,Step No,Action,Notes\nA,1,x,\n,,,Reset it');
    expect(read.unread).toEqual([
      { row: 3, reason: 'Nothing in the columns that are read.' },
    ]);
  });

  it('leaves an apostrophe alone in a file it did not write', () => {
    expect(shape(readCases("Title,Steps\nA,'-' is shown"))).toEqual([
      ['A', ["'-' is shown"]],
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

  it('reads the whole-case result column', () => {
    const { cases } = readCases(
      'Title,Steps,Case expected result\nA,x,Paid\nB,y,Sent',
    );
    expect(cases?.map((c) => c.expected)).toEqual(['Paid', 'Sent']);
  });

  it('reads a row with only an ID, or only steps', () => {
    const read = readCases('ID,Title,Steps\n7,,\n,,x\n8,B,y', {
      layout: 'cases',
    });
    expect(read.cases?.map((c) => c.id)).toEqual(['7', '', '8']);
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
    ['Title,Steps\nA,"x"y"', 'Row 2 has text after a closing quote.'],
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

  it('asks for the steps column too', () => {
    expect(readCases('Title,What\nA,x').missing).toEqual(['steps']);
  });

  it('reads exactly as many cases as the limit', () => {
    const text = `Title,Steps\n${'A,x\n'.repeat(MAX_CASES)}`;
    expect(readCases(text, { layout: 'cases' }).cases).toHaveLength(MAX_CASES);
  });

  it('takes a choice as text, and ignores one that makes no sense', () => {
    const text = 'Title,Steps,Expected\nA,x,';
    const choose = (columns: object, layout?: string) =>
      readCases(text, { columns, layout } as Parameters<typeof readCases>[1]);
    expect(choose({ expected: '-1' }).withoutExpected).toBe(true);
    expect(choose({ title: undefined }, 'step').cases?.[0].title).toBe('A');
    expect(choose({ title: 99 }).missing).toEqual(['title']);
    expect(readCases(text, null as never).cases).toHaveLength(1);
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
