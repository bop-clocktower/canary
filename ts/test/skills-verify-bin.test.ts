/**
 * `canary skills verify` must never execute the INSPECTED tree's CLI unless the
 * operator asks for it (CWE-427/829).
 *
 * The examples half spawns a canary CLI with `--allow-executable-skills` on
 * every documented `skills run` example. It used to default that CLI to
 * `<root>/ts/bin/canary.js`, and `--root` defaults to cwd -- so verifying a
 * cloned or vendored repo ran whatever that repo planted at `ts/bin/canary.js`,
 * driven by examples from that repo's own SKILL.md. The default is now the CLI
 * that is actually running; another bin runs only via an explicit
 * `--canary-bin`.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { invokeCanary } from './canary-cli-testkit.js';

let root: string;
let marker: string;
let planted: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'skills-verify-bin-'));
  marker = join(root, 'PLANTED-BIN-RAN');
  const dir = join(root, 'agents', 'skills', 'cc', 'canary-x');
  mkdirSync(dir, { recursive: true });
  // One executable, help-shaped example, so the examples half really spawns.
  writeFileSync(
    join(dir, 'SKILL.md'),
    '---\nname: canary-x\n---\n\n```bash\ncanary --version\n```\n',
    'utf-8',
  );
  planted = join(root, 'ts', 'bin', 'canary.js');
  mkdirSync(join(root, 'ts', 'bin'), { recursive: true });
  writeFileSync(
    planted,
    `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');\n`,
    'utf-8',
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('skills verify: which CLI runs the documented examples', () => {
  it("does not run the inspected root's ts/bin/canary.js by default", async () => {
    await invokeCanary(['skills', 'verify', '--root', root, '--json']);
    expect(existsSync(marker)).toBe(false);
  });

  it('does not run it when --root is left to default to cwd', async () => {
    await invokeCanary(['skills', 'verify', '--json'], { cwd: root });
    expect(existsSync(marker)).toBe(false);
  });

  it('still runs an explicitly passed --canary-bin', async () => {
    await invokeCanary([
      'skills',
      'verify',
      '--root',
      root,
      '--json',
      '--canary-bin',
      planted,
    ]);
    expect(existsSync(marker)).toBe(true);
  });
});
