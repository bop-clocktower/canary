# Plan: Manual case review, phase 2 — reading and writing CSV files

**Date:** 2026-12-20 | **Spec:** `docs/changes/case-review/proposal.md` |
**Issue:** #1884 | **Tasks:** 6 | **Integration Tier:** small

## Goal

The text of a CSV file becomes cases that `reviewCases` can review, with every
row accounted for. Cases written in the page become a CSV file that reads back
as the same cases. There is no page yet; that is phase 3.

## Decisions this plan needs approved

Building a trial version showed places where the spec is unclear or would go
wrong on ordinary files. Approving this plan approves these changes, and task 5
writes them into the spec.

| #   | The spec says                                                  | Problem                                                                                                      | This plan                                                                                               |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| P1  | "Step" is a name for the steps column                          | Our own download uses "Step" for the number, beside "Action"                                                 | "Step" is the steps column only when no better one exists. Beside "Action" it is the step number        |
| P2  | A repeated title means one row per step                        | One row per case with the same case pasted twice would be read as one case, hiding the duplicate we look for | If most steps cells hold several steps, it is one row per case                                          |
| P3  | A case with no steps gets one row in the download              | Reading it back could merge it into the case above                                                           | That row has step number 0, which always starts a new case                                              |
| P4  | A new case starts where the step number returns to 1           | Files that count from 0, and one-step cases in a row, would be read wrongly                                  | It starts at 1 or 0 when the number is not higher than the one before                                   |
| P5  | The same cases in either layout get the same advice            | One result beside three steps belongs to the whole case, so its notes name the case and not the last step    | True when results are numbered like the steps. A single result is read as the result for the whole case |
| P6  | The page recognises title, steps, expected, ID and step number | The download also has a "Case expected result" column, which would be lost when read back                    | Recognised as the result for the whole case                                                             |

**Known wrong guess:** two one-step cases in a row with the same title, no ID
and no step number look exactly like two steps of one case. They are read as one
case. The page shows its guess and lets the person switch, so this is phase 3's
job to make visible.

## Evidence so far

The three modules and their tests ran in a scratch folder outside the repo:

- 75 tests pass, and the code typechecks with the site kit's settings.
- 20,000 rounds of random cells and cases came back unchanged from a download,
  and no row went missing from random files read in both layouts. A bug planted
  to test this check was caught 1,415 times.
- 21 deliberate breaks in the code were all caught by the tests.
- 5,000 cases of ten steps (4.1 MB) take about 0.05 seconds to read and 0.4 to
  review. The limit of 5,000 can stay (criterion 12).

Not tried: a file exported from a real tool. The maintainer does that after
phase 3, and the file is never committed.

## Observable truths

1. The same cases in either layout shall get the same advice, as P5 describes.
   (Criterion 7)
2. Rows in cases, unread rows and blank rows shall add up to the rows in the
   file, not counting the header. (8)
3. An empty file, a headers-only file, an Excel file, a quote that never closes
   and a file with 5,001 cases shall each get their own message ending "Nothing
   was reviewed." (9)
4. A downloaded file read again shall give equal cases and equal advice. (10)
5. A file with no expected-result column shall set `withoutExpected`. (11)
6. 5,000 cases shall be read and reviewed within two seconds. (12)
7. If the title or steps column is not recognised, the result shall name the
   missing field, and choosing a column shall read the file.

## What stays in phase 3

- Turning bytes into text. It needs `TextDecoder`, which is not an ES builtin,
  so the page does it. The Excel check works on the decoded text.
- Refusing a file over 20 MB before reading it, using the browser's file size.
- The one line about a missing expected-result column; this phase returns the
  flag.

## File map

All paths are under `agents/skills/` unless they start with another folder.

- CREATE `lib/site-kit/case-review/csv.js` and
  `test/site-kit-case-review-csv.test.ts`
- CREATE `lib/site-kit/case-review/columns.js` and
  `test/site-kit-case-review-columns.test.ts`
- CREATE `lib/site-kit/case-review/cases.js` and
  `test/site-kit-case-review-cases.test.ts`
- MODIFY `test/lib-portability.test.ts`, `test/site-kit-rules.test.ts`,
  `test/canary-barda.test.ts`
- MODIFY `harness.config.json`, `docs/changes/case-review/proposal.md`,
  `docs/roadmap.md`

The package export does not change. `canary-test-cli/case-review` stays
`reviewCases` only, as the spec says, until another program needs the reader.
Nothing a user can reach changes, so there is no changelog entry.

## Tasks

Run commands from `agents/skills` unless a step says otherwise.

### Task 1: Text to rows and back

**Depends on:** none | **Files:** `lib/site-kit/case-review/csv.js`,
`test/site-kit-case-review-csv.test.ts`

1. Create `test/site-kit-case-review-csv.test.ts`:

   ```ts
   // CSV text to rows and back (#1884, phase 2).
   import { describe, expect, it } from 'vitest';
   import { parseCsv, toCsv } from '../lib/site-kit/case-review/csv.js';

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
       "'=1",
       "''=1",
       "'quoted'",
       ' spaced ',
       '',
       '注文',
     ])('gives %j back unchanged', (cell) => {
       expect(
         rows(
           toCsv([
             ['x', 'y'],
             [cell, 'end'],
           ]),
         ),
       ).toEqual([
         ['x', 'y'],
         [cell, 'end'],
       ]);
     });

     it('never writes a cell a spreadsheet would run', () => {
       expect(toCsv([['=1+1', '-5', '@x']])).toBe("\uFEFF'=1+1,'-5,'@x\r\n");
     });
   });
   ```

2. Run `npx vitest run test/site-kit-case-review-csv.test.ts`. It fails: the
   module does not exist.
3. Create `lib/site-kit/case-review/csv.js`:

   ```js
   // csv -- text to rows, and rows to text. Knows nothing about test cases.

   const SEPARATORS = [',', ';', '\t'];

   /** The quoted cell opening at `at`, or null when its quote never closes. */
   function quoted(text, at) {
     let value = '';
     for (let from = at + 1; ;) {
       const end = text.indexOf('"', from);
       if (end === -1) return null;
       value += text.slice(from, end);
       if (text[end + 1] !== '"') return { value, next: end + 1 };
       value += '"';
       from = end + 2;
     }
   }

   /** The separator used most in the first row with text, outside quotes. */
   function separatorOf(text) {
     const [first] = text.trimStart().match(/^(?:"[^"]*"|[^"\r\n])*/) ?? [''];
     const bare = first.replace(/"[^"]*"/g, '');
     const uses = SEPARATORS.map((s) => bare.split(s).length);
     return SEPARATORS[uses.indexOf(Math.max(...uses))];
   }

   // A cell starting with one of these runs as a formula in a spreadsheet, so a
   // downloaded cell gets one apostrophe in front and reading takes one off.
   const GUARDED = /^'(?='*[=+\-@\t\r])/;
   const RISKY = /^'*[=+\-@\t\r]/;

   /**
    * {rows} with each row's cells, or {openedOn}: the row holding a quote that
    * never closes. A cell with line breaks is still one row, as in a spreadsheet.
    */
   export function parseCsv(source) {
     const text = source.replace(/^\uFEFF/, '');
     const separator = separatorOf(text);
     const stop = new RegExp(`${separator}|\\r\\n|\\n|\\r`, 'g');
     const rows = [];
     let cells = [];
     for (let at = 0; at <= text.length;) {
       const open = text[at] === '"';
       const cell = open ? quoted(text, at) : { value: '', next: at };
       if (!cell) return { openedOn: rows.length + 1 };
       stop.lastIndex = cell.next;
       const hit = stop.exec(text);
       const end = hit?.index ?? text.length;
       const value = cell.value + text.slice(cell.next, end);
       cells.push(value.replace(GUARDED, ''));
       at = end + (hit?.[0].length ?? 1);
       if (hit?.[0] === separator) continue;
       rows.push(cells);
       cells = [];
       if (at === text.length) break;
     }
     return { rows };
   }

   function cellText(value) {
     const safe = RISKY.test(value) ? `'${value}` : value;
     return /[",;\t\r\n]|^\s|\s$/.test(safe)
       ? `"${safe.replaceAll('"', '""')}"`
       : safe;
   }

   /** Starts with a byte order mark, without which Excel misreads accents. */
   export const toCsv = (rows) =>
     `\uFEFF${rows.map((r) => `${r.map(cellText).join(',')}\r\n`).join('')}`;
   ```

4. Run the test again: 28 tests pass. Run `npm run typecheck`.
5. Commit: `feat(case-review): read and write CSV text (#1884)`

### Task 2: Columns, numbered steps and the layout guess

**Depends on:** none | **Files:** `lib/site-kit/case-review/columns.js`,
`test/site-kit-case-review-columns.test.ts`

1. Create `test/site-kit-case-review-columns.test.ts`:

   ```ts
   // Which column holds what, and the items in one cell (#1884, phase 2).
   import { describe, expect, it } from 'vitest';
   import {
     guessColumns,
     splitItems,
   } from '../lib/site-kit/case-review/columns.js';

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
     ])('%j', (headers, [id, title, steps, number, expected]) => {
       expect(guessColumns(headers)).toMatchObject({
         id,
         title,
         steps,
         number,
         expected,
       });
     });

     it('reads a long run of dots in a header quickly', () => {
       const start = performance.now();
       guessColumns([`a${'.'.repeat(100_000)}b`]);
       expect(performance.now() - start).toBeLessThan(1000);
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
       ['1. Open\n3. Pay', ['Open\n3. Pay']],
       ['Wait 1.5 seconds', ['Wait 1.5 seconds']],
       ['Open order 7. Pay', ['Open order 7. Pay']],
       ['  ', []],
     ])('%j -> %j', (cell, items) => {
       expect(splitItems(cell)).toEqual(items);
     });
   });
   ```

2. Run `npx vitest run test/site-kit-case-review-columns.test.ts`. It fails: the
   module does not exist.
3. Create `lib/site-kit/case-review/columns.js`:

   ```js
   // columns -- which column holds what, and how a file lays out its cases.

   /** Names by field, best first. A column is given to one field only. */
   const NAMES = {
     id: ['id', 'case id', 'test case id', 'key'],
     title: [
       'title',
       'test case title',
       'test case name',
       'summary',
       'name',
       'test case',
     ],
     steps: ['action', 'test steps', 'steps', 'test step', 'step'],
     number: ['step number', 'step #', 'step no', '#', 'no', 'step'],
     expected: [
       'expected result',
       'expected results',
       'expected outcome',
       'expected',
     ],
     caseExpected: ['case expected result'],
   };

   const named = (header) =>
     header
       .normalize('NFKC')
       .toLowerCase()
       .replace(/[\s_]+/g, ' ')
       .replace(/(?<![.:*])[.:*]+$/, '')
       .trim();

   /**
    * Field -> column position, or -1. "Step" holds the action only when no better
    * column does; beside an "Action" column it is the number.
    */
   export function guessColumns(headers) {
     const left = headers.map(named);
     const take = (names) => {
       const name = names.find((n) => left.includes(n));
       const at = name === undefined ? -1 : left.indexOf(name);
       if (at !== -1) left[at] = '';
       return at;
     };
     return Object.fromEntries(
       Object.entries(NAMES).map(([field, names]) => [field, take(names)]),
     );
   }

   /** Where each numbered item starts and ends, counting 1, 2, 3; else none. */
   function numbered(text, pattern) {
     const found = [];
     for (const m of text.matchAll(pattern))
       if (Number(m[1]) === found.length + 1)
         found.push({ from: m.index, to: m.index + m[0].length });
     return found.length > 0 && found[0].from === 0 ? found : [];
   }

   /**
    * The items in one cell: by numbering ("1.", "2)") at line starts, else by
    * numbering within the line, else by line.
    */
   export function splitItems(cell) {
     const text = cell.trim();
     if (text === '') return [];
     const lines = numbered(text, /^[^\S\n]*(\d+)[.)](?!\d)[^\S\n]*/gm);
     const marks =
       lines.length > 1 ? lines : numbered(text, /(?<!\S)(\d+)[.)](?:\s+|$)/g);
     if (marks.length === 0)
       return text
         .split(/[\r\n]+/)
         .map((s) => s.trim())
         .filter(Boolean);
     return marks.map(({ to }, i) => text.slice(to, marks[i + 1]?.from).trim());
   }

   /** True when a row carries on the case above it, going by ID, then title. */
   export function carriesOn(row, above) {
     if (!above) return false;
     const same = (field) => row[field] === '' || row[field] === above[field];
     return same('id') && same('title');
   }

   /**
    * 'steps' (one row per step) or 'cases' (one row per case). Only a guess: two
    * cases with one title and no ID look like two steps of one case.
    */
   export function guessLayout(rows, columns) {
     if (columns.number !== -1) return 'steps';
     const withSteps = rows.filter((r) => r.steps !== '');
     const several = withSteps.filter((r) => splitItems(r.steps).length > 1);
     if (several.length * 2 > withSteps.length) return 'cases';
     /** @type {{ id: string, title: string } | undefined} */
     let above;
     for (const row of rows) {
       if (row.steps !== '' && carriesOn(row, above)) return 'steps';
       above = { id: row.id || above?.id, title: row.title || above?.title };
     }
     return 'cases';
   }
   ```

4. Run the test again: 19 tests pass. Run `npm run typecheck`.
5. Commit: `feat(case-review): recognise columns and numbered steps (#1884)`

### Task 3: Files to cases and back

**Depends on:** Tasks 1, 2 | **Files:** `lib/site-kit/case-review/cases.js`,
`test/site-kit-case-review-cases.test.ts`

1. Create `test/site-kit-case-review-cases.test.ts`:

   ```ts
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
       expect(
         reviewCases(read.cases ?? []).advice.map((a) => a.rule),
       ).toContain('same-case');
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
       expect(read.unread).toEqual([
         { row: 3, reason: 'No title, ID or steps.' },
       ]);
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
   ```

2. Run `npx vitest run test/site-kit-case-review-cases.test.ts`. It fails: the
   module does not exist.
3. Create `lib/site-kit/case-review/cases.js`:

   ```js
   // cases -- a CSV file to cases, and cases to a CSV file.
   //
   // Every row is accounted for: in a case, unread with a reason, or blank.

   import {
     carriesOn,
     guessColumns,
     guessLayout,
     splitItems,
   } from './columns.js';
   import { parseCsv, toCsv } from './csv.js';

   export const MAX_CASES = 5000;

   /**
    * @typedef {import('./review.d.mts').Case} Case
    * @typedef {{ row: number, reason: string }} Unread
    * @typedef {{
    *   problem?: string,
    *   headers?: string[],
    *   columns?: Record<string, number>,
    *   missing?: string[],
    *   layout?: string,
    *   cases?: Case[],
    *   unread?: Unread[],
    *   withoutExpected?: boolean,
    *   rows?: number,
    *   rowsInCases?: number,
    *   blankRows?: number,
    * }} Read
    */

   const isBlank = (cells) => cells.every((c) => c.trim() === '');

   /** A row by field. A field with no column, or only spaces, is ''. */
   function byField(cells, row, columns) {
     const read = { row };
     for (const [field, at] of Object.entries(columns)) {
       const cell = cells[at] ?? '';
       read[field] = cell.trim() === '' ? '' : cell;
     }
     return read;
   }

   /** @returns {Case} */
   const start = ({ id, title, caseExpected, row }) => ({
     id,
     title,
     steps: [],
     expected: caseExpected,
     row,
   });

   function fromCaseRows(rows) {
     /** @type {Case[]} */
     const cases = [];
     /** @type {Unread[]} */
     const unread = [];
     for (const r of rows) {
       if (!r.title && !r.id && !r.steps) {
         unread.push({ row: r.row, reason: 'No title, ID or steps.' });
         continue;
       }
       const c = start(r);
       const actions = splitItems(r.steps);
       const results = splitItems(r.expected);
       const paired = actions.length === results.length;
       c.steps = actions.map((action, i) => ({
         action,
         expected: paired ? results[i] : '',
       }));
       if (!paired)
         c.expected = [r.expected, c.expected].filter(Boolean).join('\n');
       cases.push(c);
     }
     return { cases, unread };
   }

   /** The step number in a cell like "2" or "Step 2", or NaN. */
   const numberIn = (cell) => Number(cell.match(/\d+(?:\.\d+)?/)?.[0] ?? NaN);

   /**
    * One row per step. A case starts at a new ID or title, or where the number
    * goes back to 1 (or 0). A download writes 0 for a case with no steps.
    */
   function fromStepRows(rows) {
     /** @type {Case[]} */
     const cases = [];
     /** @type {Unread[]} */
     const unread = [];
     /** @type {Case | undefined} */
     let current;
     let last = NaN;
     for (const r of rows) {
       const n = numberIn(r.number);
       const restarts = n <= 1 && (!current || n <= last);
       if (restarts || ((r.id || r.title) && !carriesOn(r, current))) {
         current = start(r);
         cases.push(current);
       } else if (!current) {
         unread.push({
           row: r.row,
           reason: 'No title or ID, and no case above.',
         });
         continue;
       } else {
         current.expected ||= r.caseExpected;
       }
       const empty = !r.steps && !r.expected;
       if (!empty || n > 0)
         current.steps.push({ action: r.steps, expected: r.expected });
       // After a case with no steps, the next number always starts a case.
       last = empty && n === 0 ? Infinity : n;
     }
     return { cases, unread };
   }

   const problem = (text) => ({ problem: `${text} Nothing was reviewed.` });

   /** Excel files, new and old, by their first characters. */
   const EXCEL = /^(?:PK\u0003\u0004|\u00D0\u00CF\u0011\u00E0)/;

   /**
    * Reads a file's text. Returns {problem} when nothing can be read, or
    * {headers, columns, missing} when the person must choose a column, or the
    * cases with every row counted. `choices` replaces the guesses.
    *
    * @param {string} source
    * @param {{ columns?: Record<string, number>, layout?: string }} [choices]
    * @returns {Read}
    */
   export function readCases(source, choices = {}) {
     if (EXCEL.test(source))
       return problem('This looks like an Excel file. Save it as CSV first.');
     const { rows, openedOn } = parseCsv(source);
     if (!rows)
       return problem(`A quote that opens on row ${openedOn} never closes.`);
     const head = rows.findIndex((cells) => !isBlank(cells));
     if (head === -1) return problem('This file is empty.');
     const headers = rows[head];
     const columns = { ...guessColumns(headers), ...choices.columns };
     const missing = ['title', 'steps'].filter((f) => columns[f] === -1);
     if (missing.length > 0) return { headers, columns, missing };

     const filled = rows.flatMap((cells, i) =>
       i === head || isBlank(cells) ? [] : [byField(cells, i + 1, columns)],
     );
     if (filled.length === 0)
       return problem('This file has a header row and nothing under it.');
     const layout = choices.layout ?? guessLayout(filled, columns);
     const read =
       layout === 'steps' ? fromStepRows(filled) : fromCaseRows(filled);
     if (read.cases.length > MAX_CASES)
       return problem(
         `This file has ${read.cases.length} cases, and the limit is ${MAX_CASES}.`,
       );
     return {
       ...read,
       headers,
       columns,
       layout,
       withoutExpected: columns.expected === -1 && columns.caseExpected === -1,
       rows: rows.length - 1,
       rowsInCases: filled.length - read.unread.length,
       blankRows: rows.length - 1 - filled.length,
     };
   }

   const HEADERS = [
     'ID',
     'Title',
     'Step',
     'Action',
     'Expected result',
     'Case expected result',
   ];

   /**
    * Cases as a CSV file, one row per step, that `readCases` reads back.
    *
    * @param {Case[]} cases
    */
   export function writeCases(cases) {
     const rows = cases.flatMap(
       ({ id = '', title = '', steps, expected = '' }) =>
         steps.length === 0
           ? [[id, title, '0', '', '', expected]]
           : steps.map((s, i) => [
               id,
               title,
               String(i + 1),
               s.action,
               s.expected ?? '',
               i === 0 ? expected : '',
             ]),
     );
     return toCsv([HEADERS, ...rows]);
   }
   ```

4. Run the test again: 28 tests pass. Run `npm run typecheck`.
5. Commit: `feat(case-review): turn CSV files into cases and back (#1884)`

### Task 4: Register the files

**Depends on:** Task 3 | **Files:** the three existing tests above,
`harness.config.json`

1. Run `npm test`. Three tests that count the kit's files fail, because it has
   three more.
2. In `test/site-kit-rules.test.ts` change the count from 25 to 28. In
   `test/canary-barda.test.ts` change `2 + 23` to `2 + 26`, its comment to "26
   kit files (five in fonts/, seven in case-review/)", and `36 file` to
   `39 file`.
3. In `test/lib-portability.test.ts` add `cases.js`, `columns.js` and `csv.js`
   beside the other `site-kit/case-review/` files. They then have to lint with
   no browser or Node globals.
4. In `harness.config.json` add
   `agents/skills/lib/site-kit/case-review/cases.js` beside `review.js` in both
   `entryPoints` arrays. Nothing imports it until phase 3.
5. Run `npm test` again: everything passes. From the root run
   `harness validate`.
6. Commit: `test(site-kit): count and lint the CSV files (#1884)`

### Task 5: Update the spec

**Depends on:** Task 3 | **Files:** `docs/changes/case-review/proposal.md`,
`docs/roadmap.md` | **Category:** integration

1. Write P1 to P6 and the known wrong guess into "Reading a CSV file" and the
   download section. Reword criterion 7 to match P5.
2. Replace "Phase 2 confirms the number by timing" with the measured result.
3. Point the roadmap row's plan at this file, and say phase 2 is being built.
4. Run prettier and markdownlint from the root, then `harness validate`.
5. Commit: `docs(case-review): say how files are read (#1884)`

### Task 6: Check and open the pull request

**Depends on:** Tasks 4, 5

1. Time 5,000 generated ten-step cases through `writeCases`, `readCases` and
   `reviewCases` on the development machine. Over two seconds in all: lower
   `MAX_CASES` until it fits, and say so in the spec.
2. Run build, typecheck, format and tests in `ts`, `agents/skills` and `npm`.
3. Get an independent review. Ask it to try awkward files (merged cells, notes
   rows, headers in other words, mixed line ends), very long cells, and breaks
   that the tests miss. Fix what it finds, tests first.
4. Open the pull request with "Part of #1884". Merge when every required check
   passes by name and the branch is up to date with `main`.

## If something goes wrong

Nothing imports these files until phase 3, so reverting the pull request removes
the phase with no effect on built sites, apart from three fewer copied files.
