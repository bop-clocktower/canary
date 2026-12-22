// CSV text to rows and back (#1884, phase 2).
import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv, unguard } from '../lib/site-kit/case-review/csv.js';

const rows = (text: string) => parseCsv(text).rows;

describe('parseCsv', () => {
  it.each([
    ['commas', 'a,b\n1,2'],
    ['semicolons', 'a;b\n1;2'],
    ['tabs', 'a\tb\n1\t2'],
    ['Windows line ends', 'a,b\r\n1,2\r\n'],
    ['old Mac line ends', 'a,b\r1,2'],
    ['a byte order mark', '\uFEFFa,b\n1,2'],
    ['quotes', '"a","b"\n"1","2"'],
  ])('reads %s', (_, text) => {
    expect(rows(text)).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps separators, quotes and line breaks inside quotes', () => {
    expect(rows('a,b\n"1, ""x""\nand 2",3')).toEqual([
      ['a', 'b'],
      ['1, "x"\nand 2', '3'],
    ]);
  });

  it('ignores separators inside quoted headers when it picks one', () => {
    expect(rows('"a,b,c";d\n1;2')).toEqual([
      ['a,b,c', 'd'],
      ['1', '2'],
    ]);
  });

  it('keeps blank rows and empty last cells', () => {
    expect(rows('a,b\n\n1,')).toEqual([['a', 'b'], [''], ['1', '']]);
  });

  it('reads a quote in the middle of a cell as text', () => {
    expect(rows('a,b\n5" pipe,x')).toEqual([
      ['a', 'b'],
      ['5" pipe', 'x'],
    ]);
  });

  it('names the row a quote opens on when it never closes', () => {
    expect(parseCsv('a,b\n"1\n1",2\n3,"4\n5,6')).toEqual({ openedOn: 3 });
  });
});

describe('a file that needs care', () => {
  it('obeys a first line that names the separator', () => {
    expect(rows('sep=;\r\na,b;c\n1;2')).toEqual([
      ['a,b', 'c'],
      ['1', '2'],
    ]);
  });

  it('goes by the first row alone, even when it ends in a space', () => {
    expect(rows('a,b \n;;;;')?.[0]).toEqual(['a', 'b ']);
  });

  it('names the row where text follows a closing quote', () => {
    const stray = 'T,S,E\nA,"Open,Shows\nB,In,Shows\nC,"Out",Home';
    expect(parseCsv(stray)).toEqual({ brokenOn: 2 });
    expect(rows('a,b\n"1" ,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it.each([
    ['letters', 'x'],
    ['commas', ','],
    ['quotes', '"'],
  ])('reads 10 million %s on one line', (_, ch) => {
    expect(() => parseCsv(ch.repeat(10_000_000))).not.toThrow();
  });
});

describe('toCsv', () => {
  it.each([
    'plain',
    'a, "b"; c',
    'two\nlines',
    '=1+1',
    '+1',
    '-5',
    '@x',
    '\tx',
    '\rx',
    '\nx',
    '＝1',

    "'=1",
    "''=1",
    "'quoted'",
    ' spaced ',
    '',
    '注文',
  ])('gives %j back unchanged', (cell) => {
    const [, [read, end]] =
      rows(
        toCsv([
          ['x', 'y'],
          [cell, 'end'],
        ]),
      ) ?? [];
    expect([unguard(read), end]).toEqual([cell, 'end']);
  });

  it.each(['=1', '+1', '-1', '@x', '\tx', '\rx', '\nx', '＝1', "'=1"])(
    'puts an apostrophe before %j',
    (cell) => {
      expect(rows(toCsv([[cell]]))).toEqual([[`'${cell}`]]);
    },
  );

  it('never writes a cell a spreadsheet would run', () => {
    expect(toCsv([['=1+1', '-5', '@x']])).toBe("\uFEFF'=1+1,'-5,'@x\r\n");
  });
});
