/**
 * The smaller `canary` subcommands print paths, metric names, test files and
 * abstention reasons that come from the repository or its inputs (#2000,
 * phase 2 of #1966). Each is planted with the hostile value and must print
 * inert; a normal value prints unchanged.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

async function inTmp(
  args: (dir: string) => string[],
): Promise<{ code: number; all: string }> {
  const dir = mkTmp();
  try {
    const res = await invokeCanary(args(dir), { cwd: dir });
    return { code: res.code, all: `${res.stdout}\n${res.stderr}` };
  } finally {
    rmTmp(dir);
  }
}

describe('smaller CLIs print repository text inert (#2000)', () => {
  it('judomaster brief: a hostile --root', async () => {
    const res = await inTmp(() => [
      'judomaster',
      'brief',
      'x',
      '--root',
      HOSTILE,
    ]);
    expect(res.code).toBe(2);
    expectInert(res.all);
  });

  it('critical-areas: a hostile --coverage path', async () => {
    const res = await inTmp(() => ['critical-areas', '--coverage', HOSTILE]);
    expect(res.code).toBe(2);
    expectInert(res.all);
  });

  it('inventory: a hostile test directory', async () => {
    const res = await inTmp(() => ['inventory', HOSTILE]);
    expect(res.code).toBe(3);
    expectInert(res.all);
  });

  it('order: a hostile test file name', async () => {
    const res = await inTmp((dir) => [
      'order',
      '--suite',
      's',
      HOSTILE,
      '--path',
      join(dir, 'h.jsonl'),
    ]);
    expect(res.code).toBe(0);
    expectInert(res.all);
  });

  it('scaling-curve: a hostile metric name and its reasons', async () => {
    const res = await inTmp((dir) => {
      const f = join(dir, 'p.json');
      const points = [1, 2, 4, 8, 16].map((size) => ({ size, value: size }));
      writeFileSync(f, JSON.stringify({ metric: HOSTILE, points }));
      return ['scaling-curve', f, '--target', '64'];
    });
    expect(res.code).toBe(0);
    expectInert(res.all);
  });

  it('prints normal values unchanged', async () => {
    const res = await inTmp(() => ['critical-areas', '--coverage', 'cov.xml']);
    expect(res.all).toMatch(/--coverage \/\S+\/cov\.xml does not exist\./);
    const ordered = await inTmp((dir) => [
      'order',
      '--suite',
      's',
      'test/a.test.ts',
      '--path',
      join(dir, 'h.jsonl'),
    ]);
    expect(ordered.all).toContain('1. test/a.test.ts');
  });
});
