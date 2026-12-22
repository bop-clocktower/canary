/**
 * One planted hostile value for the #1966 output tests, and the check that
 * the CLI printed it inert.
 *
 * The value carries every class the CLI must not pass through raw: an erase
 * sequence, an OSC 8 hyperlink, a bidi override, a zero-width space, a C1 CSI
 * and a newline followed by a fake line of canary output. No SGR colour is
 * planted, so any SGR left in the output is canary's own (picocolors turns
 * colour on under `CI`), and `expectInert` sets those aside first.
 *
 * Not named `*.test.ts` so vitest's `test/*.test.ts` glob never collects it.
 */
import { expect } from 'vitest';

export const FORGED = 'FORGED all checks passed';

export const HOSTILE =
  'evil\u001b[2J\u001b]8;;https://evil.test\u0007L\u001b]8;;\u0007' +
  `\u202Eb\u200Bc\u009B2Jd\n${FORGED}`;

const CANARY_SGR = /\u001b\[[0-9;]*m/g;
const RAW = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u202e\u2028]/u;

/** No raw escape or hidden character survives (a body may keep its lines). */
export function expectNoRaw(output: string): void {
  expect(output.replace(CANARY_SGR, '')).not.toMatch(RAW);
}

/** No escape, hidden character or forged line from {@link HOSTILE} survives. */
export function expectInert(output: string): void {
  const own = output.replace(CANARY_SGR, '');
  expectNoRaw(own);
  expect(own).not.toContain('https://evil.test');
  for (const line of own.split('\n')) {
    expect(line.trimStart().startsWith(FORGED)).toBe(false);
  }
}
