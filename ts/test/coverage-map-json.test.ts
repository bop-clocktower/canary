import { describe, expect, it } from 'vitest';

import { isObj } from '../src/coverage-map/json.js';

describe('isObj (S8: the one JSON-object guard coverage-map shares)', () => {
  it('accepts a plain JSON object, empty or not', () => {
    expect(isObj({})).toBe(true);
    expect(isObj({ schema: 'canary.coverage-config/1' })).toBe(true);
  });

  it('refuses null, arrays and scalars, which JSON.parse also returns', () => {
    for (const v of [null, undefined, [], [{}], 'x', 0, true]) {
      expect(isObj(v)).toBe(false);
    }
  });
});
