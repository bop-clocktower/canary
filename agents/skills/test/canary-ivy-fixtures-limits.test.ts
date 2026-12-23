/**
 * canary-ivy (#615) -- the fixture scan stays bounded on hostile input
 * (security review: resource exhaustion). Every forward scan from a match is
 * capped, and a file over the size limits is reported as not read, never
 * dropped silently. Inputs are generated; nothing is copied from a real suite.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  MAX_BLOCK_LINES,
  MAX_DECORATOR_RUN,
  MAX_FILE_BYTES,
  MAX_FILE_LINES,
  extractBlocks,
  scanFixtures,
} from '../claude-code/canary-ivy/scripts/fixtures.mjs';

const tmps: string[] = [];
function tmp(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-ivy-lim-'));
  tmps.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const repeat = (line: string, n: number) => Array(n).fill(line);

/**
 * Just under the line limit: a wall of fixture decorators and blank lines,
 * then one def whose indented body runs past the block cap, then a wall of
 * one-line setUp defs. Before the caps, every decorator scanned to the def and
 * every def scanned its whole body: quadratic in the file length (about 2.7 s
 * for this file on a laptop before the fix).
 */
function hostilePython(): string {
  const third = Math.floor((MAX_FILE_LINES - 10) / 3);
  return [
    ...repeat('@pytest.fixture', Math.floor(third / 2)),
    ...repeat('', Math.floor(third / 2)),
    'def wall():',
    ...repeat('    x = 1', third),
    ...repeat('def setUp(self):', third),
  ].join('\n');
}

const count = (lines: string[], pattern: RegExp) =>
  lines.filter((l) => pattern.test(l)).length;

/**
 * The bound is checked on the scan's own work, not on wall-clock time (#2055).
 * `work.steps` counts every line a bounded forward scan visits, so the cap
 * decides the verdict the same way on an idle laptop and a loaded CI runner.
 * The vitest timeout is only a coarse catch for a pathological blowup the
 * counter cannot see (a scan that re-reads characters per step). These scans
 * take ~30 ms alone and up to ~2 s in a full suite at load average ~80, so
 * 10 s is wide headroom. No wall-clock read either way, so the suite
 * stays clean under canary-blackhawk --strict.
 */
const PATHOLOGICAL_MS = 10_000;

describe('bounded fixture scan', () => {
  it(
    'scans a hostile file under the line limit within the per-match caps',
    () => {
      const text = hostilePython();
      const lines = text.split('\n');
      expect(lines.length).toBeLessThanOrEqual(MAX_FILE_LINES);
      // No decorator reaches the wall def within MAX_DECORATOR_RUN, and no
      // one-line setUp clears the two-line floor.
      const work = { steps: 0 };
      expect(extractBlocks(text, 'conftest.py', work)).toEqual([]);
      // Each decorator looks at most MAX_DECORATOR_RUN lines for its def, and
      // each def scans at most MAX_BLOCK_LINES of body. Uncapped, every
      // decorator scans the whole wall to the def: about 6.6x this bound.
      const bound =
        count(lines, /^@pytest\.fixture/) * MAX_DECORATOR_RUN +
        count(lines, /^def setUp\(/) * MAX_BLOCK_LINES;
      expect(work.steps).toBeGreaterThan(0);
      expect(work.steps).toBeLessThanOrEqual(bound);
      const dir = tmp({ 'conftest.py': text });
      const result = scanFixtures([dir], dir);
      expect(result.filesScanned).toBe(1);
      expect(result.unread).toEqual([]);
    },
    PATHOLOGICAL_MS,
  );

  it(
    'scans a wall of unclosed JS hooks within the per-match cap',
    () => {
      // Every line opens a block that never closes, so every match scans
      // MAX_BLOCK_LINES lines. Brace counts are precomputed once per file, so
      // that scan is integer work, not a re-read of each line's characters.
      const line = `beforeEach(() => { const padding = '${'p'.repeat(10)}';`;
      const lines = repeat(line, MAX_FILE_LINES - 1);
      const text = lines.join('\n');
      expect(text.length).toBeLessThan(MAX_FILE_BYTES);
      const work = { steps: 0 };
      expect(extractBlocks(text, 'wall.test.ts', work)).toEqual([]);
      // Linear: at most MAX_BLOCK_LINES per match. Uncapped, each match scans
      // to end of file, about 25x this bound.
      expect(work.steps).toBeGreaterThan(lines.length);
      expect(work.steps).toBeLessThanOrEqual(lines.length * MAX_BLOCK_LINES);
    },
    PATHOLOGICAL_MS,
  );

  it('abandons a Python body that runs past the block cap', () => {
    // The hostile file's long body sits under a def that is never a match, so
    // this is the case that holds the indented-body cap itself.
    const text = [
      'def setUp(self):',
      ...repeat('    x = 1', MAX_BLOCK_LINES + 100),
      'def after(self):',
    ].join('\n');
    const work = { steps: 0 };
    expect(extractBlocks(text, 'test_long.py', work)).toEqual([]);
    expect(work.steps).toBe(MAX_BLOCK_LINES);
  });

  it('abandons a decorator whose def is past the decorator run', () => {
    const text = [
      '@pytest.fixture',
      ...repeat('', 25),
      'def late():',
      '    a = 1',
      '    b = 2',
    ].join('\n');
    expect(extractBlocks(text, 'conftest.py')).toEqual([]);
    const near = text.replace('\n'.repeat(25), '\n'.repeat(3));
    expect(extractBlocks(near, 'conftest.py')).toHaveLength(1);
  });

  it(
    'reports a file over the line limit as not read, with the reason',
    () => {
      const big = repeat('@pytest.fixture', MAX_FILE_LINES + 1).join('\n');
      const dir = tmp({ 'conftest.py': big, 'test_ok.py': 'x = 1\n' });
      const result = scanFixtures([dir], dir);
      expect(result.filesScanned).toBe(1);
      expect(result.unread).toEqual([
        {
          file: 'conftest.py',
          reason: `longer than ${MAX_FILE_LINES} lines, not parsed`,
        },
      ]);
    },
    PATHOLOGICAL_MS,
  );

  it('reports a file over the byte limit as not read without reading it', () => {
    const dir = tmp({ 'test_big.py': 'x'.repeat(MAX_FILE_BYTES + 1) });
    const result = scanFixtures([dir], dir);
    expect(result.filesScanned).toBe(0);
    expect(result.unread).toEqual([
      {
        file: 'test_big.py',
        reason: `larger than ${MAX_FILE_BYTES} bytes, not parsed`,
      },
    ]);
  });
});
