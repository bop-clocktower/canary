/**
 * The required `security` check must not pass on a scan that read nothing
 * (#1942).
 *
 * `harness check-security` exits 0 when it matches zero files. It prints
 * "0 file(s) scanned" and then reports success. `--fail-on-empty` turns that
 * into a failure, and harness recommends the flag for CI gates. Without it, a
 * moved source tree, a broken glob, or a harness default change that narrows
 * the file set would leave the required check green while it inspected nothing.
 *
 * This walks every workflow, finds every `harness check-security` call in a
 * `run:` block (following `\` line continuations), and requires the flag on
 * each one. A workflow with no such call is not a failure. The positive control
 * asserts that the required security job still has one, so the test can't go
 * vacuous if the scan is moved or renamed.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOWS = join(REPO_ROOT, '.github', 'workflows');

type Step = { name?: string; run?: string };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };

type Call = { file: string; job: string; step: string; command: string };

const SCAN = /\bharness\s+check-security\b/;

/** The scan commands in one `run:` block, joined across `\` continuations. */
function scanLines(run: string): string[] {
  return run
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .filter((line) => !/^\s*#/.test(line) && SCAN.test(line))
    .map((line) => line.trim());
}

/** Every `harness check-security` call in one workflow file. */
function scansIn(file: string): Call[] {
  const wf = loadYaml(readFileSync(join(WORKFLOWS, file), 'utf8')) as Workflow;
  return Object.entries(wf?.jobs ?? {}).flatMap(([job, def]) =>
    (def.steps ?? []).flatMap((step) =>
      scanLines(step.run ?? '').map((command) => ({
        file,
        job,
        step: step.name ?? '',
        command,
      })),
    ),
  );
}

/** Every `harness check-security` call across all workflows. */
function securityScans(): Call[] {
  return readdirSync(WORKFLOWS)
    .filter((f) => /\.ya?ml$/.test(f))
    .flatMap(scansIn);
}

describe('security scans abstain on an empty file set (#1942)', () => {
  const calls = securityScans();

  it('the required security job still runs a check-security scan', () => {
    expect(
      calls.some(
        (c) => c.file === 'harness-security.yml' && c.job === 'security',
      ),
    ).toBe(true);
  });

  it('every check-security call passes --fail-on-empty', () => {
    const missing = calls
      .filter((c) => !/--fail-on-empty\b/.test(c.command))
      .map((c) => `${c.file} › ${c.job} › ${c.step}: ${c.command}`);
    expect(missing).toEqual([]);
  });
});
