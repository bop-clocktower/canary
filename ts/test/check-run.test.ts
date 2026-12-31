/**
 * How `canary check` adds up more than one detector (proof-first slice 3): a
 * crash is named and never drops out quietly. Fake detectors, so the rules hold
 * before the second real one is wired in.
 */
import { describe, expect, it } from 'vitest';

import { isTestSetup } from '../src/check/changes.js';
import { renderCheck } from '../src/check/render.js';
import { exitCodeOf, runCheck } from '../src/check/run.js';
import type { Detector, DetectorFinding } from '../src/check/types.js';

const FINDING: DetectorFinding = {
  file: '/repo/a.test.ts',
  line: 1,
  rule: 'R1',
  anchor: 't',
  problem: 'p',
  why: 'w',
  fix: 'f',
};

const detector = (name: string, run: Detector['run']): Detector => ({
  name,
  baselineTool: `tool ${name}`,
  unit: 'test',
  run,
});
const finds = (n: number, checked = 1): Detector['run'] => {
  const findings = Array.from({ length: n }, () => FINDING);
  return () => ({ checked, findings, skipped: [], notScanned: [] });
};
const crashes: Detector['run'] = () => {
  throw new Error('boom');
};
const run = (...detectors: Detector[]) =>
  runCheck({
    path: '/repo',
    cwd: '/repo',
    detectors,
    baselines: [],
    base: undefined,
  });

describe('a detector that crashes', () => {
  it('exits 3 and is named when nothing else has a finding', () => {
    const report = run(detector('good', finds(0)), detector('bad', crashes));
    expect(exitCodeOf(report)).toBe(3);
    const out = renderCheck(report);
    expect(out).toContain('bad');
    expect(out).toContain('boom');
    expect(out).not.toContain('No new findings');
  });

  it('exits 1 when another has a new finding, and is still named', () => {
    const report = run(detector('bad', crashes), detector('good', finds(1)));
    expect(exitCodeOf(report)).toBe(1);
    expect(renderCheck(report)).toContain('boom');
  });
});

it('exits 3 when one detector checked nothing, even if another did', () => {
  const report = run(detector('a', finds(0)), detector('b', finds(0, 0)));
  expect(exitCodeOf(report)).toBe(3);
  expect(renderCheck(report)).toContain('b checked no tests');
});

it('exits 3 on a count that is not a count', () => {
  expect(exitCodeOf(run(detector('a', finds(0, NaN))))).toBe(3);
});

it.each([
  'package-lock.json',
  'web/pnpm-lock.yaml',
  'tsconfig.json',
  'ts/tsconfig.build.json',
  'vitest.config.ts',
  'e2e/playwright.config.mjs',
  'tests/conftest.py',
  'pyproject.toml',
])('reads %s as test setup', (path) => {
  expect(isTestSetup(path)).toBe(true);
});

it.each(['src/config.ts', 'package-lock.json.md', 'vitest.config.ts/a.ts'])(
  'does not read %s as test setup',
  (path) => {
    expect(isTestSetup(path)).toBe(false);
  },
);
