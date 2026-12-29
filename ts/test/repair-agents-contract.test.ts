/**
 * The agents that rewrite tests must be able to say "the product is wrong",
 * and must not read raw page captures. These are prompts, so this pins the
 * instructions, not a model's behaviour.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const AGENTS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'agents',
);
/** Whitespace collapsed, so a reflow does not fail the test. */
const read = (name: string) =>
  readFileSync(join(AGENTS, `${name}.md`), 'utf8').replace(/\s+/g, ' ');

describe.each(['canary-test-healer', 'canary-test-generator'])('%s', (name) => {
  it('can stop on a suspected product bug', () => {
    expect(read(name)).toContain('SUSPECTED_SUT_BUG');
  });

  it('refuses current behaviour as the source of an expected value', () => {
    expect(read(name)).toMatch(
      /What the (product|code) \w+( now)? is not a source/,
    );
  });

  it('reports the expected values it changed', () => {
    expect(read(name)).toContain('`old → new`');
  });
});

describe('canary-test-healer trace handling', () => {
  const healer = read('canary-test-healer');

  it('reads a trace only through the masked outline', () => {
    expect(healer).toContain('canary trace-outline');
    expect(healer).not.toMatch(/unzip -p/);
    expect(healer).toContain('Do not fall back to reading the trace');
  });

  it('names the raw captures it must not open', () => {
    expect(healer).toMatch(/do not open `error-context\.md`, screenshots/);
  });
});
