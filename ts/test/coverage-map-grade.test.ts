import { describe, expect, it } from 'vitest';

import { gradeCells } from '../src/coverage-map/grade.js';
import {
  DEPTHS,
  type Journey,
  type Placement,
} from '../src/coverage-map/types.js';

function j(over: Partial<Journey> = {}): Journey {
  return {
    id: 'login',
    name: 'Sign in',
    ui: true,
    deployables: [],
    paths: [],
    sources: ['template'],
    template: 'acme:member-app',
    undeclared: false,
    excluded: null,
    ...over,
  };
}

const P: Placement[] = [
  { file: 'a.spec.ts', journeys: ['login'], depths: ['ui_e2e'], tags: [] },
  {
    file: 'b.spec.ts',
    journeys: ['login'],
    depths: ['ui_e2e', 'a11y'],
    tags: [],
  },
  { file: 'c.test.ts', journeys: ['other'], depths: ['unit'], tags: [] },
];

describe('gradeCells at the files level', () => {
  it('reads files (n) where tests exist, gap where none, unknown for manual', () => {
    const cells = gradeCells(j(), P);
    expect(cells.ui_e2e).toEqual({ static: 'files', tests: 2 });
    expect(cells.a11y).toEqual({ static: 'files', tests: 1 });
    expect(cells.unit).toEqual({ static: 'none', tests: 0, state: 'gap' });
    expect(cells.manual).toEqual({
      static: 'none',
      tests: 0,
      state: 'unknown',
      source: 'no catalog adapter',
    });
  });

  it('counts tests placed at manual, staying unknown until P2 grades them (I7)', () => {
    const manual: Placement[] = [
      { file: 'm.md', journeys: ['login'], depths: ['manual'], tags: [] },
    ];
    expect(gradeCells(j(), manual).manual).toEqual({
      static: 'files',
      tests: 1,
      state: 'unknown',
    });
  });

  it('reads na only for ui_e2e and a11y on a ui: false journey', () => {
    const cells = gradeCells(j({ ui: false }), []);
    expect(DEPTHS.filter((d) => cells[d].state === 'na')).toEqual([
      'ui_e2e',
      'a11y',
    ]);
  });

  it('reads excluded in every cell of a notApplicable journey, never na (criterion 18)', () => {
    const cells = gradeCells(
      j({ ui: false, excluded: { reason: 'r', issue: 'i' } }),
      P,
    );
    expect(DEPTHS.map((d) => cells[d].state)).toEqual(
      Array(6).fill('excluded'),
    );
  });
});
