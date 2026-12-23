/**
 * MCP `analyze_file` stays linear and bounded on hostile input (audit pass 2
 * finding A4, CWE-1333 / CWE-400).
 *
 * `TS_FN_RE` / `TS_CONST_RE` were `^\s*…` with the `m` flag. `\s` matches a
 * newline, so at every line start the engine swallowed the whole run of blank
 * lines that followed before failing: O(n^2) in a file of newlines. One call
 * blocked the stdio server for every client (40k newlines took ~1.5 s), and the
 * whole file was read with no size cap.
 *
 * Asserted as a growth ratio, not a wall-clock budget (#2063): 8x the input
 * costs ~8x on a linear scan and ~64x on a quadratic one, whatever the load.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { MAX_ANALYZE_BYTES, extractFileFunctions } from '../src/mcp-server.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

const dir = mkdtempSync(join(tmpdir(), 'canary-analyze-redos-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let seq = 0;
function fileOf(text: string, ext = '.ts'): string {
  const p = join(dir, `f${seq++}${ext}`);
  writeFileSync(p, text);
  return p;
}

const extractOf = (text: (m: number) => string) => (m: number) => {
  const p = fileOf(text(m));
  return () => extractFileFunctions(p);
};

describe('analyze_file function extraction stays linear', () => {
  it.each([
    ['whitespace-only lines', ' \t \n', 2_000],
    ['CRLF blank lines', '\r\n', 3_000],
  ])(
    'extracts from a run of %s in linear time',
    (_label, unit, n) => {
      expectScaling(extractOf((m) => unit.repeat(n * m)));
    },
    SCALING_TIMEOUT_MS,
  );

  it('still finds indented declarations', () => {
    const p = fileOf(
      [
        'export function top() {}',
        '  async function nested() {}',
        '\tconst arrow = () => 1;',
        'export const asyncArrow = async (x) => x;',
      ].join('\n'),
    );
    expect(extractFileFunctions(p)).toEqual([
      'top',
      'nested',
      'arrow',
      'asyncArrow',
    ]);
  });
});

describe('analyze_file reads a bounded prefix', () => {
  it('caps the bytes it reads at MAX_ANALYZE_BYTES', () => {
    expect(MAX_ANALYZE_BYTES).toBeGreaterThanOrEqual(256 * 1024);
    const before = 'export function early() {}\n';
    const pad = '//'.padEnd(80, 'x') + '\n';
    const padding = pad.repeat(Math.ceil(MAX_ANALYZE_BYTES / pad.length) + 1);
    const p = fileOf(`${before}${padding}export function late() {}\n`);
    const names = extractFileFunctions(p);
    expect(names).toContain('early');
    expect(names).not.toContain('late');
  });
});
