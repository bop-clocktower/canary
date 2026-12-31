/**
 * #2098: the strict blackhawk and savant steps scanned only `ts/test` and
 * `agents/skills/test`, so every other suite went unchecked. This pins the
 * scanned list and requires each tracked test file to be under it.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';
import { loadWorkflow, stepsOf } from './required-checks-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const SCANNED = [
  'ts/test',
  'ts/src',
  'agents/skills/test',
  'npm/scripts/__tests__',
  'site/e2e',
];

/** Planted defects: `scripts/rehearse.mjs` requires the detectors to fire. */
const EXCLUDED = ['rehearsal'];

const TEST_FILE =
  /(\.(test|spec)\.[cm]?[jt]sx?|(^|\/)test_[^/]*\.py|_test\.py|Test\.php)$|(^|\/)__tests__\//;

const under = (file: string, dirs: string[]) =>
  dirs.some((dir) => file.startsWith(`${dir}/`));

describe('strict test-quality scan scope', () => {
  const steps = stepsOf(loadWorkflow('harness-quality.yml'));

  // The whole command and step, not a substring: `echo node …`, an added
  // `--update-baseline` or an `if:` would all leave the gate unable to fail.
  it.each(['blackhawk', 'savant'])('%s strictly scans every dir', (tool) => {
    const cli = `agents/skills/claude-code/${tool}/scripts/cli.mjs`;
    const gates = steps.filter(
      (s) => s.run?.includes(cli) && s.run.includes('--strict'),
    );
    expect(gates).toHaveLength(1);
    expect(gates[0]!.run!.trim().split(/\s+/)).toEqual([
      'node',
      cli,
      ...SCANNED,
      '--strict',
    ]);
    expect(gates[0]!.if).toBeUndefined();
  });

  it('leaves no tracked test file outside the scanned dirs', () => {
    const git = runCapture('git', ['-C', REPO_ROOT, 'ls-files']);
    expect(git.status).toBe(0);
    const tests = git.output.split('\n').filter((f) => TEST_FILE.test(f));
    // Zero files checked would be an abstention, not a pass.
    expect(tests.length).toBeGreaterThan(0);
    expect(tests.filter((f) => !under(f, [...SCANNED, ...EXCLUDED]))).toEqual(
      [],
    );
  });
});
