/**
 * The rest of the top-level `canary` commands print repository text: lint and
 * flake findings, framework names, feedback, a
 * scaffold error, npm's stderr and a result file's parse error (#2000, phase 2
 * of #1966). Each is planted with the hostile value and must print inert;
 * normal values print unchanged.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { MainDeps } from '../src/main-deps.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { HOSTILE, expectInert, expectNoRaw } from './hostile-text-testkit.js';

const fake = <T>(obj: unknown): T => obj as T;

const finding = (over: Record<string, unknown> = {}) => ({
  file: HOSTILE,
  line: 3,
  rule: HOSTILE,
  severity: 'critical',
  message: HOSTILE,
  suggestion: HOSTILE,
  ...over,
});

async function run(
  args: string[],
  deps: Partial<MainDeps> = {},
): Promise<{ code: number; all: string }> {
  const dir = mkTmp();
  try {
    mkdirSync(join(dir, 't'));
    writeFileSync(join(dir, 't', 'a.test.ts'), "it('x', () => {});\n");
    const res = await invokeCanary(args, { cwd: dir, deps });
    return { code: res.code, all: `${res.stdout}\n${res.stderr}` };
  } finally {
    rmTmp(dir);
  }
}

const linter = (f: Record<string, unknown>) =>
  fake<MainDeps['makeLinter']>(() => ({
    lint: () => [f],
    flakeCheck: () => [f],
  }));

describe('lint findings (#2000)', () => {
  it('review-test prints hostile findings inert', async () => {
    const res = await run(['review-test', 't'], {
      makeLinter: linter(finding()),
    });
    expect(res.code).toBe(1);
    expectInert(res.all);
  });

  it('flake-check prints hostile findings inert', async () => {
    const res = await run(['flake-check', 't'], {
      makeLinter: linter(finding()),
    });
    expect(res.code).toBe(1);
    expectInert(res.all);
  });

  it('prints a normal finding and its counts unchanged', async () => {
    const f = finding({
      file: 't/a.test.ts',
      rule: 'LINT-006',
      severity: 'warning',
      message: 'no assertion',
      suggestion: 'assert',
    });
    const res = await run(['review-test', 't'], { makeLinter: linter(f) });
    expect(res.all).toContain('[WARNING] t/a.test.ts:3 (LINT-006)');
    expect(res.all).toContain('1 finding(s): 1 warning');
  });
});

describe('other commands (#2000)', () => {
  it('feedback prints a hostile message and category inert', async () => {
    expectInert((await run(['feedback', HOSTILE])).all);
    expectInert((await run(['feedback', 'm', '--category', HOSTILE])).all);
  });

  it('init prints a hostile framework inert', async () => {
    const res = await run(['init', HOSTILE]);
    expect(res.code).toBe(2);
    expectInert(res.all);
  });

  it('frameworks prints hostile registry entries inert', async () => {
    const summary = {
      name: HOSTILE,
      category: HOSTILE,
      execution_command: HOSTILE,
      ci_flags: [HOSTILE],
      status: HOSTILE,
      tier: HOSTILE,
    };
    const res = await run(['frameworks'], {
      makeRegistry: fake(() => ({ summaries: () => [summary] })),
    });
    expectInert(res.all);
  });

  it('upgrade prints hostile npm stderr inert', async () => {
    const res = await run(['upgrade'], {
      runSubprocess: () => ({ status: 1, stdout: '', stderr: HOSTILE }),
    });
    expect(res.code).toBe(1);
    // npm's own output keeps its lines (runnerOutput); nothing hidden survives.
    expectNoRaw(res.all);
    expect(res.all).not.toContain('https://evil.test');
  });

  it('ticket-update names a bad result file, not its bytes', async () => {
    const dir = mkTmp();
    try {
      const bad = join(dir, 'r.json');
      writeFileSync(bad, `{"x": "${HOSTILE.replaceAll('\n', ' ')}`);
      const res = await invokeCanary(['ticket-update', '--result', bad]);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('not valid JSON: SyntaxError');
      expectInert(res.stderr);
    } finally {
      rmTmp(dir);
    }
  });

  it('ticket-update --dry-run prints a hostile ticket key inert', async () => {
    const res = await invokeCanary([
      ...['ticket-update', '--dry-run', '--ticket', `PROJ-1${HOSTILE}`],
    ]);
    expect(res.stdout).toContain('Unrecognised ticket key format');
    // One line: a newline in the key can no longer forge a line (#2000).
    expectInert(res.stdout);
  });
});
