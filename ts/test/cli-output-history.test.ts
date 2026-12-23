/**
 * `canary history` prints suite names, run ids, store paths and parse errors
 * that come from the results file, the store or the command line (#2000,
 * phase 2 of #1966). Each is planted with the hostile value and must print
 * inert, with canary's own colour intact; a normal value prints unchanged.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

const CI_ENV = {
  GITHUB_REPOSITORY: 'acme/widgets',
  GITHUB_REF_NAME: 'feat/x',
  GITHUB_SHA: 'deadbeefcafe1234',
};

const REPORT = {
  startTime: 1_754_000_000_000,
  testResults: [
    {
      name: 'test/a.test.ts',
      assertionResults: [
        { fullName: 'a', title: 'a', status: 'passed', duration: 5 },
      ],
    },
  ],
};

async function history(
  args: (dir: string) => string[],
): Promise<{ code: number; all: string }> {
  const dir = mkTmp();
  try {
    writeFileSync(join(dir, 'r.json'), JSON.stringify(REPORT));
    const res = await invokeCanary(['history', ...args(dir)], {
      cwd: dir,
      env: CI_ENV,
    });
    return { code: res.code, all: `${res.stdout}\n${res.stderr}` };
  } finally {
    rmTmp(dir);
  }
}

describe('history prints repository text inert (#2000)', () => {
  it('record: a hostile suite and run id', async () => {
    const args = ['record', 'r.json', '--suite', HOSTILE, '--run-id', HOSTILE];
    const dry = await history(() => [...args, '--dry-run']);
    expect(dry.code).toBe(0);
    expectInert(dry.all);
    const real = await history(() => args);
    expect(real.code).toBe(0);
    expectInert(real.all);
  });

  it('record: a hostile results path', async () => {
    const res = await history(() => ['record', HOSTILE, '--suite', 's']);
    expect(res.code).toBe(1);
    expectInert(res.all);
  });

  it('push and migrate: a hostile history file', async () => {
    expectInert((await history(() => ['push', HOSTILE])).all);
    const migrate = ['migrate', HOSTILE, '--suite', 's', '--repo', 'a/b'];
    expectInert((await history(() => migrate)).all);
  });

  it('timeline and summary: a hostile test and suite name', async () => {
    expectInert((await history(() => ['timeline', HOSTILE])).all);
    expectInert((await history(() => ['summary', HOSTILE])).all);
  });

  it('prints a normal record unchanged', async () => {
    const res = await history(() => ['record', 'r.json', '--suite', 'e2e']);
    expect(res.all).toMatch(/Recorded 1 result\(s\) for e2e \(1 passed/);
  });
});

describe('history flaky and timeline tables (#2000)', () => {
  // A store whose test name, suite, area, run id and category are planted.
  async function seeded(args: string[]): Promise<string> {
    const dir = mkTmp();
    try {
      const path = join(dir, 'test-results', 'reports', 'history-v2.jsonl');
      mkdirSync(dirname(path), { recursive: true });
      const run = (i: number) => ({
        run_id: `${HOSTILE}${i}`,
        suite: HOSTILE,
        timestamp: `2026-07-0${i}T00:00:00Z`,
        commit_sha: HOSTILE,
        passed: 0,
        failed: 0,
        flaky: 1,
        total: 1,
        tests: [
          {
            test_name: HOSTILE,
            area: HOSTILE,
            status: i % 2 ? 'flaky' : 'failed',
            failure_category: HOSTILE,
          },
        ],
      });
      const lines = [1, 2, 3, 4].map((i) => JSON.stringify(run(i)));
      writeFileSync(path, lines.join('\n') + '\n');
      const res = await invokeCanary(['history', ...args], { cwd: dir });
      return `${res.stdout}\n${res.stderr}`;
    } finally {
      rmTmp(dir);
    }
  }

  it('flaky prints hostile rows inert', async () => {
    const out = await seeded(['flaky', '--min-rate', '0']);
    expect(out).toContain('Flaky Tests');
    expectInert(out);
  });

  it('timeline prints hostile rows inert', async () => {
    const out = await seeded(['timeline', HOSTILE]);
    expect(out).toContain('Timeline:');
    expectInert(out);
  });
});
