// Types the case review modules share. The public ones are in
// site-kit/case-review/review.d.mts. Beside the kit, not in it: see
// site-kit.types.d.mts.

import type { Case, Rule } from './site-kit/case-review/review.d.mts';

/** What a column can hold. */
export type Field =
  'id' | 'title' | 'steps' | 'number' | 'expected' | 'caseExpected';

/** Field -> column position, or -1 for none. */
export type Columns = Record<Field, number>;

export type Layout = 'steps' | 'cases';

/** What the person chose instead of the guesses. */
export interface Choices {
  columns?: Partial<Columns>;
  layout?: string;
}

/** One spreadsheet row by field, and its 1-based position in the file. */
export type Row = Record<Field, string> & { row: number };

/** A case as read from a file: every text present, '' when blank. */
export type ReadCase = Case & { id: string; expected: string };

/** A row that is in no case, and why. */
export interface Unread {
  row: number;
  reason: string;
}

/** What reading a file gave: a problem, a column to choose, or cases. */
export interface Read {
  problem?: string;
  headers?: string[];
  columns?: Columns;
  missing?: Field[];
  layout?: Layout;
  cases?: Case[];
  unread?: Unread[];
  withoutExpected?: boolean;
  rows?: number;
  rowsInCases?: number;
  blankRows?: number;
}

/** A case with every text present. */
export interface FullCase {
  row?: number;
  title: string;
  expected: string;
  steps: FullStep[];
}

export interface FullStep {
  action: string;
  expected: string;
}

/** A case as similar.js compares it. */
export interface Profile {
  blank: boolean;
  /** Equal only for the same case. */
  key: string;
  title: string;
  words: Map<string, string>;
  spoken: string;
  sorted: string;
}

/** The words only one of two cases has. */
export interface Difference {
  first: string[];
  other: string[];
}

/** One case's advice before it is filed under its case. */
export interface Note {
  rule: Rule;
  step?: number;
  message: string;
}
