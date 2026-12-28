import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildFromRoot, type BuildResult } from '../src/coverage-map/build.js';
import type { GradedMap } from '../src/coverage-map/grading/types.js';
import { renderMarkdown } from '../src/coverage-map/report/render.js';
import { DEPTHS } from '../src/coverage-map/types.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'templated',
);
const mapOf = (r: BuildResult): GradedMap => {
  if (r.map === null) throw new Error(r.errors.join('\n'));
  return r.map;
};
const map = mapOf(buildFromRoot(FIXTURE));
const row = (id: string, m: GradedMap = map) => {
  const j = m.journeys.find((x) => x.id === id);
  if (j === undefined) throw new Error(`no journey ${id}`);
  return j;
};

describe('extends with templates (criterion 18)', () => {
  // @covers buildFromRoot
  it('shows every template journey', () => {
    const map = mapOf(buildFromRoot(FIXTURE));
    expect(map.journeys.map((j) => j.id)).toEqual([
      'login',
      'profile',
      'points-history',
    ]);
  });

  it('reads gap at every applicable automated depth of a journey no test reaches', () => {
    const cells = row('profile').cells;
    for (const d of DEPTHS.filter((x) => x !== 'manual')) {
      expect(cells[d], d).toEqual({
        static: 'none',
        tests: 0,
        state: 'gap',
      });
    }
    expect(cells.manual.state).toBe('unknown');
  });

  // @covers buildFromRoot
  it('merges the repo journey into the template one', () => {
    const login = row('login', mapOf(buildFromRoot(FIXTURE)));
    expect(login.sources).toEqual(['template', 'manifest']);
    expect(login.cells.ui_e2e).toEqual({ static: 'files', tests: 1 });
  });

  it('reads excluded, never na, on every cell of a notApplicable journey', () => {
    const cells = row('points-history').cells;
    expect(DEPTHS.map((d) => cells[d].state)).toEqual(
      Array(6).fill('excluded'),
    );
  });
});

describe('template suggestion (criterion 19)', () => {
  // @covers buildFromRoot
  it('suggests acme:admin-console for console/admin and adds none of its journeys', () => {
    const map = mapOf(buildFromRoot(FIXTURE));
    expect(map.suggestions).toEqual([
      {
        deployable: 'console/admin',
        kind: 'mfe',
        template: 'acme:admin-console',
      },
    ]);
    expect(map.journeys.some((j) => j.template === 'acme:admin-console')).toBe(
      false,
    );
  });

  it('prints the suggestion and the excluded row, and does not count it', () => {
    const md = renderMarkdown(map);
    expect(md).toContain(
      '- Journeys: 2 (0 undeclared; 1 excluded, not counted)',
    );
    expect(md).toContain('## Excluded journeys (not counted)');
    expect(md).toContain(
      '- console/admin (mfe) matches acme:admin-console. To require its journeys, add "acme:admin-console" to "extends" in .canary/coverage.json.',
    );
  });
});
