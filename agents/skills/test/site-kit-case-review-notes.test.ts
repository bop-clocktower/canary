// What the review page says about a review, in words (#1884 phase 3,
// criteria 16 and 20). Plain Node: notes.js uses no browser globals.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Case } from '../lib/site-kit/case-review/review.d.mts';
import { reviewCases } from '../lib/site-kit/case-review/review.js';
import {
  byCase,
  caseName,
  CHECKS,
  countsLine,
  draftAdvice,
  reviewAll,
  summaryLine,
  withoutExpectedLine,
} from '../lib/site-kit/case-review/notes.js';

const make = (
  title: string,
  steps: [string, string?][] = [],
  more: Partial<Case> = {},
): Case => ({
  title,
  steps: steps.map(([action, expected]) => ({ action, expected })),
  ...more,
});
const rules = (advice: { rule: string }[]) => advice.map((a) => a.rule);

describe('reviewAll', () => {
  it('reviews nothing when there is nothing, and says so', () => {
    expect(reviewAll([], null)).toEqual({ reviewed: 0, advice: [] });
    expect(summaryLine(0, 0, 0)).toMatch(/^Nothing was reviewed/);
  });

  it('compares written cases with the file (P9)', () => {
    const written = [make('Log in', [['Open the page', 'The form shows']])];
    const file = { cases: [make('Log in', [['Press Log in', 'Home shows']])] };
    const { reviewed, advice } = reviewAll(written, file);
    expect(reviewed).toBe(2);
    const titles = advice.filter((a) => a.rule === 'same-title');
    expect(titles.map((a) => a.cases)).toEqual([[0, 1]]);
    expect(rules(advice)).not.toContain('same-case');
  });

  it('drops missing results for the file only when it has no such column', () => {
    const written = [make('Written', [['Do a thing']])];
    const file = {
      cases: [make('From file', [['Do another thing']])],
      withoutExpected: true,
    };
    const { advice } = reviewAll(written, file);
    const missing = advice.filter((a) => a.rule === 'no-final-expected');
    expect(missing.map((a) => a.cases)).toEqual([[0]]);
    // With the column there, the file's case keeps its note.
    const kept = reviewAll(written, { ...file, withoutExpected: false });
    expect(
      kept.advice.filter((a) => a.rule === 'no-final-expected'),
    ).toHaveLength(2);
  });
});

describe('draftAdvice (criterion 16)', () => {
  const cases = [
    make('Log in', [['', 'Something'], ['Press go']], {
      expected: 'works as expected',
    }),
    make('Log in', [['Open it', 'It opens']]),
    make('Empty'),
  ];
  const { advice } = reviewCases(cases);

  it('holds back what the draft lacks, and keeps the rest', () => {
    expect(rules(advice)).toEqual(
      expect.arrayContaining(['blank-step', 'filler-expected', 'same-title']),
    );
    const shown = draftAdvice(advice, 0);
    const forDraft = shown.filter((a) => a.cases.includes(0));
    expect(rules(forDraft).sort()).toEqual(['filler-expected', 'same-title']);
    // Every note about the other cases stays, the empty one's no-steps too.
    const others = (list: typeof advice) =>
      list.filter((a) => !a.cases.includes(0));
    expect(others(shown)).toEqual(others(advice));
    expect(rules(others(shown))).toContain('no-steps');
  });

  it('holds back no-steps and no-final-expected for the draft', () => {
    const lacking = reviewCases([make('A'), make('B', [['Do it']])]).advice;
    expect(rules(draftAdvice(lacking, 0))).toEqual(['no-final-expected']);
    expect(rules(draftAdvice(lacking, 1))).toEqual(['no-steps']);
  });

  it('changes nothing without a draft', () => {
    expect(draftAdvice(advice, undefined)).toEqual(advice);
  });
});

describe('countsLine and summaryLine (criterion 20)', () => {
  it('counts cases, and unread rows when there are some', () => {
    expect(countsLine(1)).toBe('1 case reviewed.');
    expect(countsLine(42, 3)).toBe(
      "42 cases reviewed, 3 rows couldn't be read.",
    );
    expect(countsLine(2, 1)).toBe("2 cases reviewed, 1 row couldn't be read.");
  });

  it('says what no notes does not mean', () => {
    expect(summaryLine(42, 0, 0)).toBe(
      '42 cases reviewed. No notes from 6 checks. Cases reworded to say the same thing are not looked for.',
    );
    expect(summaryLine(42, 3, 0)).toBe(
      "42 cases reviewed, 3 rows couldn't be read. No notes from 6 checks. Cases reworded to say the same thing are not looked for.",
    );
    expect(summaryLine(42, 0, 5)).toBe('42 cases reviewed.');
  });

  it('counts every rule the published types name', () => {
    const types = readFileSync(
      new URL('../lib/site-kit/case-review/review.d.mts', import.meta.url),
      'utf8',
    );
    const union = types.match(/export type Rule =([^;]*);/)![1];
    expect(union.match(/'[a-z-]+'/g)).toHaveLength(CHECKS);
  });
});

describe('caseName and byCase', () => {
  it('names a case by its label, then its ID and title', () => {
    expect(caseName({ id: ' ABC-1 ', title: 'Log in', steps: [] }, 2)).toBe(
      'Case 3 · ABC-1 Log in',
    );
    expect(caseName({ id: 'ABC-2', title: '', row: 14, steps: [] }, 0)).toBe(
      'Row 14 · ABC-2',
    );
    expect(caseName({ title: '', steps: [] }, 0)).toBe('Case 1');
  });

  it("uses the label reviewCases' own notes use", () => {
    const twice = (more: Partial<Case>) => {
      const c = make(
        'Same',
        [['Press save', 'The list shows the new item']],
        more,
      );
      return [c, c];
    };
    for (const cases of [twice({}), twice({ row: 14 })]) {
      const [note] = reviewCases(cases).advice;
      const label = caseName(cases[0], 0).split(' · ')[0];
      expect(note.message).toBe(`Same as ${label.toLowerCase()}.`);
    }
  });

  it('files a group under its second case, in advice order, once per case', () => {
    const cases = [make('A'), make('B'), make('C'), make('D')];
    const advice = [
      { rule: 'no-steps', cases: [1], message: 'one' },
      { rule: 'same-case', cases: [0, 3], message: 'two' },
      { rule: 'no-steps', cases: [1], message: 'three' },
    ];
    expect(byCase(cases, advice)).toEqual([
      { at: 1, name: 'Case 2 · B', notes: ['one', 'three'] },
      { at: 3, name: 'Case 4 · D', notes: ['two'] },
    ]);
  });

  it('names the file that has no expected-result column', () => {
    expect(withoutExpectedLine('cases.csv')).toBe(
      'cases.csv has no expected-result column, so missing results are not noted.',
    );
  });
});
