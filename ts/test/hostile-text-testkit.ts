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
 * {@link MD_PROBE} and {@link expectInertMarkdown} do the same for a Markdown
 * comment body (#1964).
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

/**
 * A Markdown probe for comment bodies (#1964), #1956's p04 shape: a mention,
 * an issue reference, an inline link, a raw tag and the invisible classes.
 */
export const MD_PROBE =
  'x @octocat see #12 [docs](https://e.test) <img src=x> ' +
  '\u202e rev \u200b zw \u009b 2J';

/** The invisible classes MD_PROBE carries, and every other Cc/Cf but LF. */
const INVISIBLE = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Body text outside every code span: the only text GitHub can link. */
function outsideCode(body: string): string {
  return body.replace(/(`+)[^`][\s\S]*?\1/g, ' ');
}

/** No live mention, issue reference, inline link or raw tag; nothing hidden. */
export function expectInertMarkdown(body: string): void {
  expect(body).not.toMatch(INVISIBLE);
  const live = outsideCode(body);
  expect(live).not.toMatch(/(?<!\\\[)@octocat/);
  expect(live).not.toMatch(/(?<!\\)#12/);
  expect(live).not.toMatch(/(?<!\\)\]\(/);
  expect(live).not.toMatch(/(?<!\\)<img/);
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
