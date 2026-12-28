import { describe, expect, it } from 'vitest';

import {
  CELL_STATES,
  COUNTS_AS_COVERED,
} from '../src/coverage-map/grading/types.js';

describe('grading vocabulary (wildcat D3)', () => {
  it('lists the eight cell states in the spec order', () => {
    expect(CELL_STATES).toEqual([
      'covered',
      'stale',
      'skipped',
      'waived',
      'na',
      'gap',
      'unknown',
      'excluded',
    ]);
  });

  it('counts only covered and waived toward every depth', () => {
    expect(CELL_STATES.filter((s) => COUNTS_AS_COVERED.has(s))).toEqual([
      'covered',
      'waived',
    ]);
  });
});
