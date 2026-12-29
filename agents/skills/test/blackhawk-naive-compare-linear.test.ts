/**
 * blackhawk's naive-datetime comparison rule stays linear (audit pass 2
 * finding F5, CWE-1333).
 *
 * `NAIVE_COMPARE` led with an unanchored `(?:\w+\.)*datetime` chain, so on a
 * long dotted run the engine re-walked the chain from every start offset:
 * O(n^2). The strict CI step scans every line a PR touches with no length cap,
 * so one long line stalled the job (40k chars took ~3 s).
 *
 * Asserted as a growth ratio, not a wall-clock budget (#2063).
 */
import { describe, expect, it } from 'vitest';

import { scanText } from '../claude-code/blackhawk/scripts/scanner.mjs';
import { expectScaling } from './site-kit-scaling.js';

const SCALING_TIMEOUT_MS = 120_000;

const scanOf = (line: (m: number) => string) => (m: number) => {
  const text = `def test_x():\n    x = ${line(m)}\n`;
  return () => scanText(text, 'test_x.py');
};

describe('blackhawk NAIVE_COMPARE stays linear', () => {
  it.each([
    ['a dotted chain', 'a.', 2_000],
    ['a dotted chain ending in datetime', 'a.', 2_000, 'datetime'],
    ['a dotted chain ending in strptime', 'a.', 2_000, 'strptime'],
  ])(
    'scans %s in linear time',
    (_label, unit, n, tail = '') => {
      expectScaling(scanOf((m) => `${unit.repeat(n * m)}${tail}`));
    },
    SCALING_TIMEOUT_MS,
  );

  it('still flags qualified and bare naive comparisons', () => {
    const flagged = (line: string) =>
      scanText(`def test_x():\n    assert ${line}\n`, 'test_x.py').some(
        (f: { ruleId: string }) => f.ruleId.startsWith('BH004'),
      );
    expect(flagged('d < datetime.datetime(2024, 1, 1)')).toBe(true);
    expect(flagged('d < datetime(2024, 1, 1)')).toBe(true);
    expect(flagged('datetime.datetime(2024, 1, 1) > d')).toBe(true);
    expect(flagged('d == datetime.strptime(s, "%Y")')).toBe(true);
    // A name merely ending in datetime is not the datetime constructor.
    expect(flagged('d == mydatetime(2024)')).toBe(false);
  });
});
