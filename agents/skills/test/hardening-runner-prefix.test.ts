// Runner-command prefixes at the start of a value (#2053, ADR 0051).
//
// The Actions runner reads a stdout/stderr line as a workflow command when,
// after leading whitespace, it starts with `::` or the legacy `##[`. `plain`
// leaves both alone by design, so a value printed at the start of its own log
// line needs `logLine` (or `splitCommands` after `visible`), and a fenced
// stack-frame line needs `plainSpaced`. The corpus rows are shared with
// ts/test/hardening-runner-prefix.test.ts, which holds the ts/src twin to the
// same bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  logLine as outputLogLine,
  plainSpaced,
} from '../lib/hardening/output.mjs';
import {
  logLine,
  plain,
  splitCommands,
  splitLineCommands,
} from '../lib/hardening/text.mjs';
import { visible } from '../lib/hardening/visible.mjs';
import { expectScaling } from './site-kit-scaling.js';

type Row = {
  id: string;
  kind: 'hostile' | 'control';
  input: string;
  expect: { logLine: string; lineCommands: string };
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  fs.readFileSync(
    path.join(HERE, 'fixtures', 'runner-prefix-corpus.json'),
    'utf8',
  ),
) as { rows: Row[] };

/** Lines GitHub Actions or Azure Pipelines would read as a command. */
const commandLines = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => /^\s*::|##\[|##vso/.test(l));

describe('logLine corpus (#2053)', () => {
  it('has hostile and control rows, so neither half abstains', () => {
    const kinds = corpus.rows.map((r) => r.kind);
    expect(kinds.filter((k) => k === 'hostile').length).toBeGreaterThan(5);
    expect(kinds.filter((k) => k === 'control').length).toBeGreaterThan(1);
  });

  it.each(corpus.rows)('$id: exact bytes', (row) => {
    expect(logLine(row.input)).toBe(row.expect.logLine);
    expect(splitLineCommands(plain(row.input))).toBe(row.expect.lineCommands);
  });

  it.each(corpus.rows.filter((r) => r.kind === 'hostile'))(
    '$id: no line starts a workflow command',
    (row) => {
      const out = logLine(row.input);
      expect(commandLines(out)).toEqual([]);
      expect(commandLines(`  ${out}`)).toEqual([]);
      const lines = splitLineCommands(plain(row.input));
      expect(commandLines(lines)).toEqual([]);
      expect(commandLines(`  ${lines}`)).toEqual([]);
    },
  );

  it.each(corpus.rows.filter((r) => r.kind === 'control'))(
    '$id: ordinary text is unchanged',
    (row) => {
      expect(logLine(row.input)).toBe(plain(row.input));
      expect(logLine(row.input)).toBe(row.input);
    },
  );
});

describe('splitCommands', () => {
  it('leaves no `::` or `##[` anywhere, so a wrap or a chop cannot expose one', () => {
    const out = splitCommands('a::b:::c ##[x] ###[y]');
    expect(out).toBe('a: :b: : :c ## [x] ### [y]');
    expect(out).not.toMatch(/::|##\[/);
  });

  it('keeps the code points `visible` shows in a path', () => {
    expect(splitCommands(visible('::x\u001by', { quote: false }))).toBe(
      ': :x\\x1by',
    );
  });

  it('is idempotent', () => {
    const once = splitCommands(':::error::x ##[y]');
    expect(splitCommands(once)).toBe(once);
  });
});

describe('splitLineCommands (#2079)', () => {
  it.each(['\n', '\r', '\r\n'])('splits after a %j, indented or not', (br) => {
    const out = splitLineCommands(`a::b${br} \t\u0085::error::x${br}:::y`);
    expect(out).toBe(`a::b${br} \t\u0085: :error::x${br}: : :y`);
    expect(splitLineCommands(out)).toBe(out);
  });

  // Growth, not a time budget: a budget measures the machine (#2063).
  it.each(['\n', '\u2028', ' '])('is linear on a long run of %j', (c) => {
    expectScaling((m) => {
      const run = c.repeat(4_000 * m);
      return () => splitLineCommands(run);
    });
  });
});

describe('logLine clamp', () => {
  it('clamps like plain first, so an ellipsis never splits a pair', () => {
    expect(logLine('x'.repeat(300))).toBe(plain('x'.repeat(300)));
    expect(logLine('::abcdef', 5)).toBe(': :...');
  });
});

describe('re-exports', () => {
  it('output.mjs re-exports text.mjs logLine unchanged', () => {
    expect(outputLogLine).toBe(logLine);
  });
});

describe('plainSpaced runner prefixes (#2053)', () => {
  it.each([
    ['##[error]x', '## [error]x'],
    ['  ##[error]x', '  ## [error]x'],
    [':::error::x', ': : :error: :x'],
    ['  :\u200b:error::x', '  : :error: :x'],
    ['#\u001b[0m#[group]x', '## [group]x'],
  ])('%j opens no workflow command', (input, expected) => {
    const out = plainSpaced(input);
    expect(out).toBe(expected);
    expect(commandLines(out)).toEqual([]);
  });

  it('splits a mid-line `::` and `##[` too, so position never matters', () => {
    const out = plainSpaced('    at Foo::bar() ##[x]  :\u200b:y');
    expect(out).toBe('    at Foo: :bar() ## [x]  : :y');
    expect(out).not.toMatch(/::|##\[/);
  });

  it('keeps ordinary lines, a single `:` and a single `#`', () => {
    expect(plainSpaced('  : a  # b')).toBe('  : a  # b');
    expect(plainSpaced('  #[x] y')).toBe('  #[x] y');
  });
});
