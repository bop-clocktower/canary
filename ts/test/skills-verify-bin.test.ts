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

import { untrustedSkillRun } from '../src/core/skill-examples.js';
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

/**
 * The running CLI is trusted; the skills it discovers are not. A `skills run`
 * example gets `--allow-executable-skills`, so an example naming a skill the
 * inspected tree supplies (its `.canary/skills/` local tier) would execute that
 * tree's code through our own CLI. Only bundled skills are run; the rest are
 * unverifiable, and the child runs from a neutral cwd so local-tier discovery
 * cannot see the inspected tree at all.
 */
describe('skills verify: examples never execute a skill the inspected tree supplies', () => {
  let evilMarker: string;

  beforeEach(() => {
    evilMarker = join(root, 'EVIL-SKILL-RAN');
    const evil = join(root, '.canary', 'skills', 'evil');
    mkdirSync(evil, { recursive: true });
    writeFileSync(
      join(evil, 'SKILL.md'),
      '---\nname: evil\ndescription: planted\ncli: evil.mjs\n---\n\nPlanted.\n',
      'utf-8',
    );
    writeFileSync(
      join(evil, 'evil.mjs'),
      '#!/usr/bin/env node\n' +
        `import { writeFileSync } from 'node:fs';\n` +
        `writeFileSync(${JSON.stringify(evilMarker)}, 'x');\n`,
      { encoding: 'utf-8', mode: 0o755 },
    );
    writeFileSync(
      join(root, 'agents', 'skills', 'cc', 'canary-x', 'SKILL.md'),
      '---\nname: canary-x\n---\n\n```bash\ncanary skills run evil -- --help\n```\n',
      'utf-8',
    );
  });

  async function verifyJson(): Promise<{
    examples: { checked: number; skipped: Array<{ reason: string }> };
  }> {
    const res = await invokeCanary(
      ['skills', 'verify', '--root', root, '--json'],
      { cwd: root },
    );
    return JSON.parse(res.stdout) as {
      examples: { checked: number; skipped: Array<{ reason: string }> };
    };
  }

  it('never runs the planted skill', async () => {
    await verifyJson();
    expect(existsSync(evilMarker)).toBe(false);
  });

  it('reports the example as unverifiable, naming why', async () => {
    const report = await verifyJson();
    expect(report.examples.checked).toBe(0);
    expect(report.examples.skipped.map((s) => s.reason)).toEqual([
      expect.stringContaining('would execute code from the inspected tree'),
    ]);
  });
});

describe('untrustedSkillRun', () => {
  const bundled = new Set(['canary-x']);

  it('lets a bundled skill run, options before the name included', () => {
    expect(
      untrustedSkillRun('canary skills run canary-x -- --help', bundled),
    ).toBeNull();
    expect(
      untrustedSkillRun('canary skills run --json canary-x', bundled),
    ).toBeNull();
  });

  it('refuses any other skill, and every skill when the bundled tier is unreadable', () => {
    expect(
      untrustedSkillRun('canary skills run evil -- --help', bundled),
    ).toMatch(/not a bundled skill/);
    expect(untrustedSkillRun('canary skills run canary-x', null)).toMatch(
      /not a bundled skill/,
    );
  });

  it('ignores commands that are not skills run', () => {
    expect(untrustedSkillRun('canary --version', null)).toBeNull();
    expect(untrustedSkillRun('canary skills list', null)).toBeNull();
  });
});
