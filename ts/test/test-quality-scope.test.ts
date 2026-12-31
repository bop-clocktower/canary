/**
 * #2098: the strict blackhawk and savant steps scanned only `ts/test` and
 * `agents/skills/test`, so every other suite went unchecked. This pins the
 * scanned list and requires each tracked test file to be under it.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';
import { commandLines, loadWorkflow } from './required-checks-testkit.js';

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
  const lines = commandLines(loadWorkflow('harness-quality.yml'));

  it.each(['blackhawk', 'savant'])('%s scans every listed dir', (tool) => {
    const cli = `agents/skills/claude-code/${tool}/scripts/cli.mjs `;
    const runs = lines.filter((l) => l.includes(cli) && l.includes('--strict'));
    expect(runs).toHaveLength(1);
    const args = runs[0]!.split(cli)[1]!.split(/\s+/);
    expect(args.filter((a) => !a.startsWith('--'))).toEqual(SCANNED);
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
