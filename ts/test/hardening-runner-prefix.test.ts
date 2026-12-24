/**
 * The ts/src twin of `logLine` / `splitCommands` (#2053), held to the exact
 * bytes of agents/skills/test/fixtures/runner-prefix-corpus.json, the corpus
 * agents/skills/test/hardening-runner-prefix.test.ts runs against the skill
 * module. The two copies ship separately (ADR 0051), so this parity test is
 * what keeps them one policy.
 *
 * The scripts' `logLine` (scripts/lib/workflow-command.mjs) is checked here
 * too: it is the skill module's helper with the scripts' 4000-point clamp.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { logLine, plain, splitCommands } from '../src/core/hardening/index.js';
import { splitLineCommands } from '../src/core/hardening/text.js';

type Row = {
  id: string;
  kind: 'hostile' | 'control';
  input: string;
  expect: { logLine: string; lineCommands: string };
};

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const corpus = JSON.parse(
  readFileSync(
    join(REPO_ROOT, 'agents/skills/test/fixtures/runner-prefix-corpus.json'),
    'utf8',
  ),
) as { rows: Row[] };

const commandLines = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => /^\s*::|##\[|##vso/.test(l));

describe('ts/src logLine against the shared corpus (#2053)', () => {
  it('reads a non-empty corpus', () => {
    expect(corpus.rows.length).toBeGreaterThan(10);
  });

  it.each(corpus.rows)('$id: exact bytes', (row) => {
    expect(logLine(row.input)).toBe(row.expect.logLine);
    expect(splitLineCommands(plain(row.input))).toBe(row.expect.lineCommands);
    if (row.kind === 'hostile')
      expect(commandLines(logLine(row.input))).toEqual([]);
    else expect(logLine(row.input)).toBe(plain(row.input));
  });

  it('splitCommands leaves no pair anywhere', () => {
    expect(splitCommands('a::b ###[c]')).toBe('a: :b ### [c]');
  });
});

describe('scripts/lib/workflow-command.mjs logLine', () => {
  it('is the shared helper with the scripts 4000-point clamp', async () => {
    const mod = (await import(
      pathToFileURL(join(REPO_ROOT, 'scripts/lib/workflow-command.mjs')).href
    )) as {
      logLine(v: unknown, max?: number): string;
      plain(v: unknown, max?: number): string;
    };
    const long = `::${'z'.repeat(1000)}`;
    expect(mod.logLine(long)).toBe(splitCommands(mod.plain(long)));
    expect(mod.logLine(long).length).toBeGreaterThan(1000);
    for (const row of corpus.rows) {
      expect(mod.logLine(row.input)).toBe(row.expect.logLine);
    }
  });
});
