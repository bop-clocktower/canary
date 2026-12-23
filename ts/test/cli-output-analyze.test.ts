/**
 * `canary analyze` prints, and `digest` writes to `--output`, Markdown reports
 * built from the history store, whose test names and suites are repository
 * text (#2000, phase 2 of #1966). The CLI shows each report through `block`:
 * no escape or hidden character reaches the terminal or a file. The reports
 * keep their lines, so a newline inside a table cell is a renderer-level gap,
 * tracked for phase 3; this file holds the sink to `expectNoRaw`.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { HOSTILE, expectInert, expectNoRaw } from './hostile-text-testkit.js';

const HISTORY_REL = join('test-results', 'reports', 'history-v2.jsonl');

function seed(dir: string, name: string): void {
  const path = join(dir, HISTORY_REL);
  mkdirSync(dirname(path), { recursive: true });
  const run = (i: number) => ({
    run_id: `r${i}`,
    suite: name,
    timestamp: `2026-07-0${i}T00:00:00Z`,
    passed: 0,
    failed: 0,
    flaky: 1,
    total: 1,
    commit_sha: 'aaa',
    tests: [{ test_name: name, status: 'flaky', error_text: name }],
  });
  const lines = [1, 2, 3].map((i) => JSON.stringify(run(i)));
  writeFileSync(path, lines.join('\n') + '\n', 'utf-8');
}

async function analyze(name: string, args: string[]) {
  const dir = mkTmp();
  try {
    seed(dir, name);
    const res = await invokeCanary(['analyze', ...args], { cwd: dir });
    const out = join(dir, 'out');
    const files = args.includes('--output')
      ? readdirSync(out).map((f) => readFileSync(join(out, f), 'utf-8'))
      : [];
    return { ...res, files };
  } finally {
    rmTmp(dir);
  }
}

describe('analyze reports (#2000)', () => {
  it('flaky shows a hostile test name with no raw escape', async () => {
    const res = await analyze(HOSTILE, ['flaky', '--min-rate', '0']);
    expect(res.code).toBe(0);
    // A Markdown table cell: md flattens it to one escaped line (#2000).
    expect(res.stdout).toContain('| evil');
    expectNoRaw(res.stdout);
  });

  it('digest writes hostile names to --output with no raw escape', async () => {
    const res = await analyze(HOSTILE, ['digest', '--output', 'out']);
    expectNoRaw(res.stdout);
    expect(res.files.length).toBeGreaterThan(0);
    for (const body of res.files) expectNoRaw(body);
  });

  it('digest prints a hostile --output directory inert', async () => {
    const dir = mkTmp();
    try {
      seed(dir, 't');
      const out = join(dir, 'o\u001b[2J\u202e');
      const res = await invokeCanary(['analyze', 'digest', '--output', out], {
        cwd: dir,
      });
      expectInert(res.stdout);
    } finally {
      rmTmp(dir);
    }
  });

  it('prints a normal test name unchanged', async () => {
    const res = await analyze('test_pay', ['flaky', '--min-rate', '0']);
    // Markdown-escaped since #2000: renders as test_pay.
    expect(res.stdout).toContain('| test\\_pay |');
  });
});
