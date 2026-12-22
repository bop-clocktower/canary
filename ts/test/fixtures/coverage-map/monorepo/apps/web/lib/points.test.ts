import { describe, expect, it } from 'vitest';

import { addPoints } from './points.js';

describe('addPoints', () => {
  it('adds earned points to the balance', () => {
    expect(addPoints(100, 50)).toBe(150);
  });
});
