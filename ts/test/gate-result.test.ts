/**
 * Tests for the shared gate-abstention helper (#508, no-silent-abstention
 * D3/D4/D7): a check that verified zero items has abstained, not passed.
 */
import { describe, expect, it } from 'vitest';

import {
  EXIT_ABSTAINED,
  errnoCode,
  gateOutcome,
  GateResult,
} from '../src/core/gate-result.js';

const WARN = '\u{26A0}';

function result<F>(
  checked: number,
  findings: F[] = [],
  skipped?: { name: string; reason: string }[],
): GateResult<F> {
  // `exactOptionalPropertyTypes` distinguishes an absent `skipped` from one
  // present-and-undefined, and `GateResult` means the former — so the key is
  // omitted rather than set to undefined.
  return skipped === undefined
    ? { checked, findings }
    : { checked, findings, skipped };
}

describe('gate-result helper', () => {
  it('reserves exit 3 for abstained (D4)', () => {
    expect(EXIT_ABSTAINED).toBe(3);
  });

  it('gate + zero denominator abstains loudly with exit 3', () => {
    const o = gateOutcome(result(0), 'gate');
    expect(o.exitCode).toBe(EXIT_ABSTAINED);
    expect(o.abstained).toBe(true);
    expect(o.summaryLine.toLowerCase()).toContain('abstained');
    expect(o.summaryLine).toContain(WARN);
  });

  it('advisory + zero denominator warns unmissably but exits 0 (D3)', () => {
    const o = gateOutcome(result(0), 'advisory');
    expect(o.exitCode).toBe(0);
    expect(o.abstained).toBe(true);
    expect(o.summaryLine.toLowerCase()).toContain('abstained');
    expect(o.summaryLine).toContain(WARN);
  });

  // #2097: a denominator is a count. Infinity and 0.5 both beat a bare
  // `checked > 0`, so each read as "All Infinity run check(s) passed".
  const INVALID: [string, number][] = [
    ['-1', -1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['0.5', 0.5],
    ['1.5', 1.5],
    ['9007199254740992', Number.MAX_SAFE_INTEGER + 1],
  ];

  it.each(INVALID)('denominator %s abstains, never passes', (shown, bad) => {
    for (const kind of ['gate', 'advisory'] as const) {
      const o = gateOutcome(result(bad), kind);
      expect(o.exitCode).toBe(kind === 'gate' ? EXIT_ABSTAINED : 0);
      expect(o.abstained).toBe(true);
      expect(o.summaryLine).toBe(
        `${WARN} Abstained \u{2014} verified zero items; this is not a pass.` +
          ` (invalid check count: ${shown})`,
      );
    }
  });

  it('-0 is a plain zero: it abstains without an invalid-count note', () => {
    for (const kind of ['gate', 'advisory'] as const) {
      const o = gateOutcome(result(-0), kind);
      expect(o).toEqual(gateOutcome(result(0), kind));
      expect(o.abstained).toBe(true);
      expect(o.summaryLine).not.toContain('invalid');
    }
  });

  it('a count that is not a number abstains and cannot forge a line', () => {
    // Unvalidated JSON reaches the helper with whatever type it carried.
    const forged = '5\n\u{1B}[32mAll checks passed' as unknown as number;
    const o = gateOutcome(result(forged), 'gate');
    expect(o.exitCode).toBe(EXIT_ABSTAINED);
    expect(o.summaryLine).not.toMatch(/[\n\u{1B}]/u);
    expect(o.summaryLine).toContain('(invalid check count: 5 All checks');
  });

  it('the largest safe integer is still a valid count', () => {
    const o = gateOutcome(result(Number.MAX_SAFE_INTEGER), 'gate');
    expect(o.exitCode).toBe(0);
    expect(o.abstained).toBe(false);
  });

  it('a finding outranks an invalid denominator too', () => {
    const o = gateOutcome(result(Number.POSITIVE_INFINITY, ['x']), 'gate');
    expect(o.exitCode).toBe(1);
    expect(o.abstained).toBe(false);
  });

  it('findings outrank abstention: a finding proves something was checked', () => {
    const o = gateOutcome(result(0, ['x']), 'gate');
    expect(o.exitCode).toBe(1);
    expect(o.abstained).toBe(false);
    expect(o.summaryLine).toContain('1 finding(s) across 0 checked');
  });

  it('advisory clean pass uses the same run-count summary', () => {
    const o = gateOutcome(result(2), 'advisory');
    expect(o.exitCode).toBe(0);
    expect(o.abstained).toBe(false);
    expect(o.summaryLine).toContain('All 2 run check(s) passed');
  });

  it('gate with findings exits 1, not abstained', () => {
    const o = gateOutcome(result(3, ['finding']), 'gate');
    expect(o.exitCode).toBe(1);
    expect(o.abstained).toBe(false);
    expect(o.summaryLine).toContain('1 finding(s) across 3 checked');
  });

  it('advisory with findings still exits 0', () => {
    expect(gateOutcome(result(2, ['x']), 'advisory').exitCode).toBe(0);
  });

  it('clean pass says how many were run (D7 phrasing)', () => {
    const o = gateOutcome(result(4), 'gate');
    expect(o.exitCode).toBe(0);
    expect(o.abstained).toBe(false);
    expect(o.summaryLine).toContain('All 4 run check(s) passed');
  });

  it('clean-pass noun is parameterizable via opts.noun', () => {
    const o = gateOutcome(result(4), 'advisory', { noun: 'item(s)' });
    expect(o.summaryLine).toContain('All 4 run item(s) passed');
  });

  // #1993: the ADR 0051 policy -- the whole ANSI sequence goes, a control
  // or line break becomes a space, a format character is deleted.
  it('skip names cannot forge output lines (control chars stripped)', () => {
    const skipped = [
      { name: 'evil\u{1B}[32mOK\nAll checks passed', reason: 'spoof' },
    ];
    const o = gateOutcome(result(1, [], skipped), 'gate');
    expect(o.summaryLine).not.toContain('\n');
    expect(o.summaryLine).not.toContain('\u{1B}');
    expect(o.summaryLine).toContain(
      '(1 skipped: evilOK All checks passed [spoof])',
    );
  });

  it('a skip REASON cannot forge output lines either (#579)', () => {
    // Rendering `reason` (#579) made it a second injection surface; it is
    // sanitized on the same terms as `name`.
    const skipped = [
      { name: 'probe', reason: 'ok\u{1B}[32m\nAll checks passed' },
    ];
    const o = gateOutcome(result(1, [], skipped), 'gate');
    expect(o.summaryLine).not.toContain('\n');
    expect(o.summaryLine).not.toContain('\u{1B}');
    expect(o.summaryLine).toContain(
      '(1 skipped: probe [ok All checks passed])',
    );
  });

  it('a skip name cannot hide or reorder text (#1993)', () => {
    const skipped = [
      { name: 'a\u{202E}b\u{200B}c\u{9B}31m\u{2028}d\u{E0041}', reason: 'r' },
    ];
    const o = gateOutcome(result(1, [], skipped), 'gate');
    expect(o.summaryLine).toContain('(1 skipped: abc d [r])');
  });

  it('skipped entries always render and never count as passed (D7)', () => {
    const skipped = [
      { name: 'mcp-probe', reason: 'no consent' },
      { name: 'net-check', reason: 'offline' },
    ];
    const clean = gateOutcome(result(4, [], skipped), 'gate');
    expect(clean.summaryLine).toContain('All 4 run check(s) passed');
    // #579: the CAUSE travels with the name. A reader who sees only names
    // cannot tell a configured skip from a built-in, non-configurable one.
    expect(clean.summaryLine).toContain(
      '(2 skipped: mcp-probe [no consent]; net-check [offline])',
    );
    // Skipped-everything is an abstention, not a pass.
    const allSkipped = gateOutcome(result(0, [], skipped), 'gate');
    expect(allSkipped.abstained).toBe(true);
    expect(allSkipped.exitCode).toBe(EXIT_ABSTAINED);
    expect(allSkipped.summaryLine).toContain('(2 skipped:');
    // Findings line carries the suffix too.
    const found = gateOutcome(result(3, ['f'], skipped), 'gate');
    expect(found.summaryLine).toContain('(2 skipped:');
  });

  it('entries sharing a reason are grouped, not repeated (#579)', () => {
    // Doctor's skip reasons are full remedy sentences, not short tokens like
    // the guardian's. Repeating one per name turned a 25-char summary into a
    // 183-char line saying the same thing twice. Names group under the reason
    // they share, in first-appearance order.
    const skipped = [
      { name: 'repo-access', reason: 'needs consent' },
      { name: 'cli-tooling', reason: 'needs consent' },
    ];
    const o = gateOutcome(result(3, [], skipped), 'gate');
    expect(o.summaryLine).toContain(
      '(2 skipped: repo-access, cli-tooling [needs consent])',
    );
  });
});

/**
 * The classifier that decides whether a caught error may become a
 * {@link SkipEntry} at all (#704). Getting this wrong in the loose direction
 * relabels a defect inside a scanner as a tidy abstention -- the whole point of
 * the doctrine is that a broken instrument stays loud, so anything that is not
 * plainly "the filesystem said no" has to keep throwing.
 */
describe('errnoCode (#704)', () => {
  it.each(['ENOENT', 'EACCES', 'EISDIR', 'EMFILE', 'E2BIG'])(
    'recognises the libuv/POSIX code %s',
    (code) => {
      expect(errnoCode(Object.assign(new Error('x'), { code }))).toBe(code);
    },
  );

  it.each(['ERR_INVALID_ARG_TYPE', 'ERR_STRING_TOO_LONG', 'MODULE_NOT_FOUND'])(
    'rejects the Node programmer-error code %s',
    (code) => {
      expect(errnoCode(Object.assign(new Error('x'), { code }))).toBeNull();
    },
  );

  it('rejects a non-string code, and every non-object throwable', () => {
    // A thrown value need not be an Error at all; the classifier must not
    // explode on the shapes a `catch` can genuinely receive.
    expect(errnoCode(Object.assign(new Error('x'), { code: 2 }))).toBeNull();
    expect(errnoCode(new Error('no code at all'))).toBeNull();
    expect(errnoCode('ENOENT')).toBeNull();
    expect(errnoCode(null)).toBeNull();
    expect(errnoCode(undefined)).toBeNull();
  });
});
