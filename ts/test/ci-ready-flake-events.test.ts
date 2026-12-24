/**
 * #1523: one flake must not turn `ci-ready` red.
 *
 * The check fails only when ONE test is at or over the 10% rate AND has at
 * least two separate events in its window. An event is one passed-on-retry run
 * or one failure episode. Not a flip: one failure makes two of those.
 */
import { describe, expect, it } from 'vitest';

import { scoreCiReady, type CiCheck } from '../src/core/ci-ready.js';
import {
  parseCriticalAreas,
  parseInventory,
} from '../src/core/inventory-checks.js';

const STATUS: Record<string, string> = {
  P: 'passed',
  F: 'failed',
  R: 'flaky', // passed on a retry
  S: 'skipped',
};

/** One suite's runs, oldest first; each test is a string of status letters. */
function suite(name: string, tests: Record<string, string>) {
  const count = Math.max(...Object.values(tests).map((s) => s.length));
  return Array.from({ length: count }, (_, i) => ({
    suite: name,
    timestamp: new Date(Date.UTC(2026, 9, 1, i)).toISOString(),
    reporter_format: 'playwright',
    tests: Object.entries(tests).flatMap(([test_name, seq]) =>
      seq[i] ? [{ test_name, status: STATUS[seq[i]!]! }] : [],
    ),
  }));
}

function flakiness(...suites: ReturnType<typeof suite>[]): CiCheck {
  const report = scoreCiReady({
    runs: suites.flat(),
    historyPath: 'history-v2.jsonl',
    inventory: parseInventory(null),
    criticalAreas: parseCriticalAreas(null),
    workingTree: null,
  });
  return report.checks.find((c) => c.name === 'flakiness')!;
}

const p = (n: number): string => 'P'.repeat(n);
const STEADY = suite('other', { steady: p(30) });

describe('#1523 the owner-decision table', () => {
  const ROWS: [string, string, 'pass' | 'warn' | 'fail', string][] = [
    ['skipped x7, passed x13', `SSSSSSS${p(13)}`, 'pass', '0 flaky'],
    ['1 failure in 30 runs', `${p(14)}F${p(15)}`, 'warn', 'at 7%'],
    ['1 failure in 20 runs', `${p(9)}F${p(10)}`, 'warn', 'at 11%'],
    ['skipped x7, 1 failure', `SSSSSSS${p(11)}FP`, 'warn', 'at 17%'],
    ['1 retry in 8 runs', `${p(4)}R${p(3)}`, 'warn', 'at 13%'],
    [
      '3 failures in 30 runs',
      `${p(9)}F${p(9)}F${p(9)}F`,
      'fail',
      'at 17% on cross-run flips, 3 separate events',
    ],
  ];

  it.each(ROWS)('%s, one suite', (_name, seq, verdict, said) => {
    const f = flakiness(suite('api', { login: seq }));
    expect(f.verdict).toBe(verdict);
    expect(f.reason).toContain(said);
  });

  it.each(ROWS)('%s, several suites', (_name, seq, verdict, said) => {
    const f = flakiness(suite('api', { login: seq }), STEADY);
    expect(f.verdict).toBe(verdict);
    expect(f.reason).toContain(said);
  });
});

describe('#1523 what counts as one event', () => {
  it.each([
    // A regression that stayed broken for three runs is one thing going wrong.
    ['consecutive failures are one', `${p(5)}FFF${p(5)}`, 'warn', 1],
    ['a skip does not split a failure', `${p(5)}FSF${p(5)}`, 'warn', 1],
    ['a pass between failures does', `${p(5)}FPF${p(5)}`, 'fail', 2],
    ['each retried run is one', `${p(5)}RR${p(5)}`, 'fail', 2],
    ['a retry and a failure add up', `${p(4)}R${p(3)}F${p(4)}`, 'fail', 2],
    ['a failure in the first run counts', `F${p(8)}F${p(4)}`, 'fail', 2],
    // One flip is a step change: regression-candidates' subject, not a flake.
    ['a break with no recovery is none', `${p(4)}R${p(3)}FF`, 'warn', 1],
  ])('%s', (_name, seq, verdict, events) => {
    const f = flakiness(suite('api', { login: seq }));
    expect(f.verdict).toBe(verdict);
    expect(f.reason).toContain(
      `${events} separate event${events === 1 ? '' : 's'}`,
    );
  });
});

describe('#1523 one test must meet both conditions', () => {
  // 1 failure in 12 runs scores 18%; 3 retries in 30 score exactly 10%.
  const ONCE = `${p(5)}F${p(6)}`;
  const OFTEN = `${p(9)}R${p(9)}R${p(9)}R`;

  it('fails on, and names, the repeat offender under a higher single event', () => {
    const f = flakiness(suite('api', { once: ONCE, often: OFTEN }));
    expect(f).toEqual({
      name: 'flakiness',
      verdict: 'fail',
      reason:
        '2 flaky or alternating test(s) across 30 run(s) (window 30); ' +
        'failing on often at 10% on retry-flake, 3 separate events',
      measure: { value: 0.1, unit: 'ratio', denominator: 30 },
    });
  });

  it('does the same when the two tests are in different suites', () => {
    const f = flakiness(
      suite('api', { once: ONCE }),
      suite('web', { often: OFTEN }),
    );
    expect(f.verdict).toBe('fail');
    expect(f.reason).toContain('failing on often in web at 10%');
  });

  it('does not add up events across tests', () => {
    const f = flakiness(suite('api', { a: ONCE, b: ONCE, c: ONCE }));
    expect(f.verdict).toBe('warn');
  });

  it('does not combine one test over the rate with another over the count', () => {
    const rare = `${p(14)}R${p(14)}R`; // 2 events, 7%
    const f = flakiness(suite('api', { once: ONCE, rare }));
    expect(f.verdict).toBe('warn');
    expect(f.reason).toBe(
      '2 flaky or alternating test(s) across 30 run(s) (window 30); ' +
        'worst is once at 18% on cross-run flips, 1 separate event; ' +
        'fails only when one test has 10% or more and 2 or more events',
    );
  });

  it('names the highest rate whatever the order, and the first on a tie', () => {
    const rare = `${p(14)}R${p(15)}`; // 1 event, 3%
    const named = (tests: Record<string, string>) =>
      /worst is (\w+) at/.exec(flakiness(suite('api', tests)).reason)?.[1];
    expect(named({ rare, once: ONCE })).toBe('once');
    expect(named({ once: ONCE, rare })).toBe('once');
    expect(named({ first: ONCE, second: ONCE })).toBe('first');
  });

  it('measures flips over the transitions between runs', () => {
    // 12 runs have 11 transitions, and one failure makes 2 flips.
    const f = flakiness(suite('api', { once: ONCE }));
    expect(f.measure).toEqual({
      value: 0.182,
      unit: 'ratio',
      denominator: 11,
    });
  });

  it('never rounds a rate below the limit up to it', () => {
    // 2 of 21 is 9.5%: "at 10%" beside "fails at 10% or more" contradicts itself.
    const f = flakiness(suite('api', { login: `${p(9)}R${p(9)}RP` }));
    expect(f.verdict).toBe('warn');
    expect(f.reason).toContain('at 9% on retry-flake, 2 separate events');
  });
});
