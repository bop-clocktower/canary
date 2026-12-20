// Types of `canary-test-cli/case-review`.

export interface Step {
  action: string;
  expected?: string;
}

export interface Case {
  id?: string;
  title: string;
  steps: Step[];
  /** An expected result for the whole case. */
  expected?: string;
  /** The spreadsheet row the case starts on; notes use it as the name. */
  row?: number;
}

export type Rule =
  | 'no-steps'
  | 'blank-step'
  | 'no-final-expected'
  | 'filler-expected'
  | 'same-case'
  | 'same-title';

export interface Advice {
  rule: Rule;
  /** Positions in the input. In a group, the first is the reference. */
  cases: number[];
  /** 1-based. */
  step?: number;
  message: string;
  /** Same title only: one entry per case after the first. */
  differs?: { first: string[]; other: string[] }[];
}

/** Advice on manual test cases. Never a verdict, and never a score. */
export function reviewCases(
  cases: Case[],
  options?: { withoutExpected?: boolean },
): { reviewed: number; advice: Advice[] };
