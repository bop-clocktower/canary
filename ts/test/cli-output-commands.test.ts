/**
 * `canary run`, `heal-test` and the migrate reports print runner output,
 * source lines, overlay skill names, details and config warnings (#1966).
 * Each is planted with the hostile value. `run` keeps the runner's colour and
 * lines; everything else must print inert. Normal values print unchanged.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  FreshnessReport,
  MigrationReport,
  SkillDeployResult,
  SkillFreshnessResult,
} from '../src/core/migrator.js';
import { HealChange, HealResult } from '../src/core/pattern-healer.js';
import type { MainDeps } from '../src/main-deps.js';
import { invokeCanary } from './canary-cli-testkit.js';
import {
  FORGED,
  HOSTILE,
  expectInert,
  expectNoRaw,
} from './hostile-text-testkit.js';

const fake = <T>(obj: unknown): T => obj as T;

function withTmp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'canary-1966-'));
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

describe('run: runner output (#1966)', () => {
  const run = (stdout: string, stderr: string) =>
    withTmp(async (dir) => {
      const file = join(dir, 'a.test.ts');
      writeFileSync(file, 'x\n');
      // Captured raw: the testkit's own stdout strips SGR.
      const raw: string[] = [];
      const res = await invokeCanary(['run', file, 'vitest'], {
        deps: {
          out: (line) => raw.push(line),
          err: (line) => raw.push(line),
          makeExecutor: () => fake({ execute: () => [1, stdout, stderr] }),
        },
      });
      res.stdout = raw.join('\n');
      expect(res.code).toBe(1);
      expectNoRaw(res.stdout.replaceAll('\n', ''));
      result = res;
    });
  let result = { stdout: '', stderr: '' };

  it('strips what can deceive, keeping the runner lines', async () => {
    await run(HOSTILE, HOSTILE);
    expect(result.stdout).not.toContain('https://evil.test');
    // The runner printed this line itself (on stdout and stderr): it stays.
    const forged = result.stdout.split('\n').filter((l) => l === FORGED);
    expect(forged).toHaveLength(2);
  });

  it("keeps the runner's own SGR colour", async () => {
    const coloured =
      '\u001b[32m\u2713\u001b[39m adds\n\u001b[31mFAIL\u001b[39m';
    await run(coloured, '');
    expect(result.stdout).toContain(coloured);
  });
});

describe('heal-test (#1966)', () => {
  const heal = (r: HealResult) =>
    withTmp(async (dir) => {
      const file = join(dir, 't.py');
      writeFileSync(file, 'x=1\n');
      const res = await invokeCanary(['heal-test', file, '--dry-run'], {
        deps: { makeHealer: () => fake({ heal: () => r }) },
      });
      expect(res.code).toBe(0);
      result = res.stdout;
    });
  let result = '';

  it('prints hostile source lines, rule and skip reasons inert', async () => {
    const r = new HealResult('t.py');
    r.changes.push(new HealChange(2, HOSTILE, HOSTILE, HOSTILE, HOSTILE));
    r.skipped.push(HOSTILE);
    await heal(r);
    // `visible` shows the planted OSC as text, so no URL check here.
    expectNoRaw(result);
    for (const line of result.split('\n'))
      expect(line.trimStart().startsWith(FORGED)).toBe(false);
    // A source line keeps its spacing and shows the Trojan Source override.
    expect(result).toContain('\\u{202e}b\\u{200b}c\\x9b2Jd');
  });

  it('prints a normal change unchanged', async () => {
    const r = new HealResult('t.py');
    r.changes.push(new HealChange(2, 'HEAL-001', '  a  = 1 ', 'b', 'desc'));
    await heal(r);
    expect(result).toContain('  - a  = 1');
    expect(result).toContain('(HEAL-001) desc');
  });
});

describe('migrate reports (#1966)', () => {
  const migrate = (args: string[], migrator: object) =>
    withTmp(async (dir) => {
      const overlay = join(dir, 'overlay');
      mkdirSync(overlay);
      const res = await invokeCanary(
        ['migrate', '--path', dir, '--from', overlay, ...args],
        {
          deps: {
            home: () => dir,
            makeMigrator: (() =>
              fake({
                unknownFrameworkMessage: () => null,
                detect: () => ({ is_harness_project: true }),
                ...migrator,
              })) as MainDeps['makeMigrator'],
          },
        },
      );
      result = `${res.stdout}\n${res.stderr}`;
    });
  let result = '';

  it('--check prints hostile skill names and details inert', async () => {
    const results = ['stale', 'local_edit', 'refused', 'missing'].map(
      (status) => new SkillFreshnessResult(HOSTILE, 'd', status, HOSTILE),
    );
    await migrate(['--check'], {
      checkFreshness: () => new FreshnessReport('node', null, results),
    });
    expectInert(result);
  });

  it('--apply prints hostile config warnings and skill notes inert', async () => {
    const report = new MigrationReport({
      framework: 'vitest',
      shape: 'node',
      dry_run: true,
      config_warnings: [HOSTILE],
      deployed_skills: [new SkillDeployResult(HOSTILE, 'refused', HOSTILE)],
    });
    await migrate([], { migrate: () => report });
    expectInert(result);
  });

  it('prints a hostile migrate error inert', async () => {
    await migrate([], {
      migrate: () => {
        throw new Error(HOSTILE);
      },
    });
    expectInert(result);
  });

  it('prints a normal freshness report unchanged', async () => {
    const stale = new SkillFreshnessResult('canary-katana', 'd', 'stale', 'v2');
    await migrate(['--check'], {
      checkFreshness: () => new FreshnessReport('node', null, [stale]),
    });
    expect(result).toContain('- `canary-katana` \u2014 v2');
  });
});
