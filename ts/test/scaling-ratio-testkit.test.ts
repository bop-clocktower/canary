/**
 * The scaling-ratio testkit reads the shape it claims (#2063): a planted
 * quadratic reads over the linear ceiling, a linear scan reads inside the
 * band, and a call that ignores its input reads under the floor, so a dead
 * measurement cannot pass as linear.
 */
import { describe, expect, it } from 'vitest';

import {
  LINEAR,
  expectScaling,
  measureScaling,
} from './scaling-ratio-testkit.js';

/** Sums every char code of `s`: one pass, linear. */
const linear = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i);
  return n;
};

/** Re-reads the prefix at every step: quadratic. */
const quadratic = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++)
    for (let j = 0; j <= i; j++) n += s.charCodeAt(j);
  return n;
};

const sized = (fn: (s: string) => number, base: number) => (m: number) => {
  const s = 'a'.repeat(base * m);
  return () => fn(s);
};

describe('scaling-ratio testkit', () => {
  it('reads a linear scan inside the band', () => {
    expectScaling(sized(linear, 20_000));
  });

  it('reads a planted quadratic over the ceiling', () => {
    const r = measureScaling(sized(quadratic, 400), LINEAR.growth);
    expect(r.ratio).toBeGreaterThan(LINEAR.maxRatio);
  });

  it('reads a call that ignores its input under the floor', () => {
    const r = measureScaling(() => () => linear('abc'), LINEAR.growth);
    expect(r.ratio).toBeLessThan(LINEAR.minRatio);
  });
});
