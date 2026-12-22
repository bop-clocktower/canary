import { describe, expect, it } from 'vitest';

import {
  DEPLOYABLE_KINDS,
  DEPTHS,
  DEPTH_GROUPS,
  UI_DEPTHS,
  applies,
} from '../src/coverage-map/types.js';

describe('coverage-map vocabulary (wildcat D2, D4)', () => {
  it('uses the six depth ids in dashboard order', () => {
    expect(DEPTHS).toEqual(['unit', 'api', 'ui_e2e', 'manual', 'perf', 'a11y']);
  });

  it('splits the depths into two groups covering all six once', () => {
    expect([...DEPTH_GROUPS.works, ...DEPTH_GROUPS.experience]).toEqual(DEPTHS);
  });

  it('marks only ui_e2e and a11y as needing a UI', () => {
    expect([...UI_DEPTHS].sort()).toEqual(['a11y', 'ui_e2e']);
  });

  it('drops only the UI depths for a journey declared ui: false', () => {
    expect(DEPTHS.filter((d) => applies(d, true))).toEqual(DEPTHS);
    expect(DEPTHS.filter((d) => applies(d, false))).toEqual([
      'unit',
      'api',
      'manual',
      'perf',
    ]);
  });

  it('lists the seven deployable kinds with package last', () => {
    expect(DEPLOYABLE_KINDS).toEqual([
      'web',
      'mobile',
      'mfe',
      'service',
      'cms',
      'cli',
      'package',
    ]);
  });
});
