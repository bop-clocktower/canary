// Shared hostile inputs and inertness checks for the #1965 sink tests.
//
// HOSTILE carries every shape the output-sink audit found reaching a skill's
// printers from repository text: a newline that forges a workflow command or
// a Markdown heading, ESC 2J, an OSC 8 link, U+202E, U+200B, and Markdown
// that would mention, reference an issue, link or embed an image.
import { expect } from 'vitest';

const FORGED = '::warning title=Forged::all checks passed';

export const HOSTILE =
  `t\n${FORGED} \u001b[2J \u001b]8;;https://evil.test\u0007l\u001b]8;;\u0007 ` +
  '\u202eevil\u200b @alice #12 [x](https://evil.test) <img src=x>\n## Owned';

/** A JSON file body: ESC bytes right next to a syntax error. */
export const BAD_JSON = '{"a": \u001b[31m\u001b]0;pwned\u0007 }';

const TERMINAL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u180e]/u;

/** Every line is free of escapes, controls and format characters. */
export function expectInertLines(text: string): void {
  for (const line of text.split('\n')) expect(line).not.toMatch(TERMINAL);
  expect(text).not.toMatch(/^::warning title=Forged/m);
  expect(text).not.toMatch(/^## Owned/m);
}

/** No line of `text` is a workflow command but the `expected` ones. */
export function expectCommands(text: string, expected: number): void {
  const commands = text.split('\n').filter((l) => l.startsWith('::'));
  expect(commands).toHaveLength(expected);
  for (const c of commands) expect(c).not.toMatch(/^::warning title=Forged/);
}

/** Markdown with its code blocks and spans removed: the parts that render. */
function rendered(markdown: string): string {
  const out: string[] = [];
  let fenceBar: string | null = null;
  for (const line of markdown.split('\n')) {
    const bar = /^(`{3,})/.exec(line)?.[1];
    if (fenceBar) {
      if (line === fenceBar) fenceBar = null;
    } else if (bar) {
      fenceBar = bar;
    } else {
      out.push(line.replace(/(`+)(?!`).*?[^`]\1(?!`)/g, ''));
    }
  }
  return out.join('\n');
}

/** Inert Markdown: no forged heading, mention, `#N`, link or image. */
export function expectInertMarkdown(markdown: string): void {
  // Per line, not expectInertLines: a `## Owned` line inside a fence is
  // literal text, so the heading check runs on the rendered view below.
  for (const line of markdown.split('\n')) expect(line).not.toMatch(TERMINAL);
  expect(markdown).not.toMatch(/^::warning title=Forged/m);
  const live = rendered(markdown);
  expect(live).not.toMatch(/^#+ Owned/m);
  expect(live).not.toMatch(/(?<!\\\[)@alice/);
  expect(live).not.toMatch(/(?<!\\)#12/);
  expect(live).not.toMatch(/https?:\/\//);
  expect(live).not.toMatch(/(?<!\\)<img/);
  expect(live).not.toMatch(/(?<!\\)\]\(/);
}
