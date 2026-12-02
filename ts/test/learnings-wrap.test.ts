/**
 * Unit tests for `scripts/lib/learnings-wrap.mjs` (#1820).
 *
 * `.harness/learnings.md` is append-only and linted by the required
 * `docs-lint` check at 80 columns (#1815). Harness skills append each
 * learning as one long bullet, so the pre-commit hook splits the NEW overlong
 * lines and leaves everything already in `HEAD` alone. These cases pin the
 * wrapper's contract: new lines wrap with the file's two-space continuation,
 * history is byte-identical, unbreakable tokens terminate, the output is a
 * fixed point, and wrapping never changes what the markdown renders as.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIB = join(REPO_ROOT, 'scripts', 'lib', 'learnings-wrap.mjs');

type Rewrap = (
  staged: string,
  head: string,
  width?: number,
) => { text: string; wrapped: number };

const { rewrapNewLines } = (await import(pathToFileURL(LIB).href)) as {
  rewrapNewLines: Rewrap;
};

const HISTORY = [
  '# Learnings',
  '',
  '## 2026-05-14 — Multi-Provider LLM execution',
  '',
  '- [skill:harness-execution] [outcome:success] All 5 tasks completed; 33 unit',
  '  tests pass across all providers',
  '',
].join('\n');

const LONG_BULLET =
  '- [skill:harness-execution] [outcome:gotcha] The arch baseline points at a ' +
  'commit on a peer branch, not an ancestor of main, so verify the baseline ' +
  'blob at the merge-base rather than trusting or dismissing the label.';

function longest(text: string): number {
  return Math.max(...text.split('\n').map((l) => l.length));
}

describe('rewrapNewLines (#1820)', () => {
  it('wraps a long appended bullet with a two-space continuation', () => {
    const staged = `${HISTORY}${LONG_BULLET}\n`;

    const { text, wrapped } = rewrapNewLines(staged, HISTORY);

    expect(wrapped).toBe(1);
    expect(longest(text)).toBeLessThanOrEqual(80);
    const added = text.slice(HISTORY.length).trimEnd().split('\n');
    expect(added.length).toBeGreaterThan(1);
    expect(added[0].startsWith('- [skill:harness-execution]')).toBe(true);
    for (const line of added.slice(1)) expect(line).toMatch(/^ {2}\S/);
    // Same words, same order: wrapping only moves line breaks.
    expect(added.join(' ').replace(/\s+/g, ' ')).toBe(LONG_BULLET);
  });

  it('leaves lines already in HEAD byte-identical, even when long', () => {
    const historicLong = `- ${'old '.repeat(30).trim()}`;
    const head = `${HISTORY}${historicLong}\n`;
    const staged = `${head}${LONG_BULLET}\n`;

    const { text } = rewrapNewLines(staged, head);

    expect(text.startsWith(head)).toBe(true);
  });

  it('returns the input unchanged when no new line is too long', () => {
    const staged = `${HISTORY}- short new learning\n`;

    expect(rewrapNewLines(staged, HISTORY)).toEqual({
      text: staged,
      wrapped: 0,
    });
  });

  it('lets an unbreakable token overflow alone and terminates', () => {
    const url = `https://example.invalid/${'a'.repeat(120)}`;
    const staged = `${HISTORY}- see ${url} for the full trace of it\n`;

    const { text } = rewrapNewLines(staged, HISTORY);

    // MD013 ignores a line with no whitespace past the limit, so every line
    // must either fit or carry its only break before column 80.
    for (const line of text.split('\n')) {
      if (line.length > 80) expect(line.slice(80)).not.toMatch(/\s/);
    }
    expect(text).toContain(`  ${url}`);
  });

  it('is idempotent', () => {
    const staged = `${HISTORY}${LONG_BULLET}\n`;
    const once = rewrapNewLines(staged, HISTORY).text;

    expect(rewrapNewLines(once, HISTORY)).toEqual({ text: once, wrapped: 0 });
  });

  it('never starts a continuation with a block marker', () => {
    // The text before each marker fills exactly 80 columns, so a plain greedy
    // break would start the continuation with the marker.
    for (const marker of ['-', '*', '+', '1.', '2)', '#', '>']) {
      const bullet =
        `- ${'abcd '.repeat(15)}xyz ${marker} ` + 'more words after it here';
      expect(bullet.indexOf(` ${marker} `)).toBe(80);
      const { text } = rewrapNewLines(`${HISTORY}${bullet}\n`, HISTORY);
      for (const line of text.slice(HISTORY.length).split('\n').slice(1)) {
        expect(line).not.toMatch(/^\s*(?:[-*+>]|#+|\d+[.)])(?:\s|$)/);
      }
      // Carrying a word down, not overflowing the marker onto the row above,
      // is what keeps this MD013-clean.
      expect(longest(text)).toBeLessThanOrEqual(80);
    }
  });

  it('keeps the indent of a nested item and of a continuation line', () => {
    const nested = `  - ${'nested '.repeat(14).trim()}`;
    const cont = `  ${'continued '.repeat(10).trim()}`;
    const { text } = rewrapNewLines(`${HISTORY}${nested}\n${cont}\n`, HISTORY);
    const added = text.slice(HISTORY.length).trimEnd().split('\n');

    expect(longest(text)).toBeLessThanOrEqual(80);
    expect(added[0].startsWith('  - nested')).toBe(true);
    expect(added[1]).toMatch(/^ {4}\S/);
    const contLines = added.filter((l) => l.includes('continued'));
    expect(contLines.length).toBeGreaterThan(1);
    for (const line of contLines) expect(line).toMatch(/^ {2}\S/);
  });

  it('skips headings, tables and fenced code', () => {
    const heading = `## ${'heading '.repeat(12).trim()}`;
    const table = `| ${'cell | '.repeat(14).trim()}`;
    const code = 'x'.repeat(10) + ' y'.repeat(50);
    const staged = `${HISTORY}${heading}\n\n${table}\n\n\`\`\`text\n${code}\n\`\`\`\n`;

    expect(rewrapNewLines(staged, HISTORY)).toEqual({
      text: staged,
      wrapped: 0,
    });
  });

  it('wraps every overlong line of a brand-new file', () => {
    const staged = `# Learnings\n\n${LONG_BULLET}\n`;

    const { text, wrapped } = rewrapNewLines(staged, '');

    expect(wrapped).toBe(1);
    expect(longest(text)).toBeLessThanOrEqual(80);
  });

  it('does not add a trailing newline the file did not have', () => {
    const noNewline = `${HISTORY}${LONG_BULLET}`;

    const { text } = rewrapNewLines(noNewline, HISTORY);

    expect(text.endsWith('\n')).toBe(false);
  });
});
