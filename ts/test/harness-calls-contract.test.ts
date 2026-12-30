/**
 * Contract: the canary commands and folders harness calls keep working (#1949).
 *
 * Harness degrades quietly. If a call fails or its output has a new shape,
 * harness carries on as if canary were not installed, and nothing goes red on
 * either side. So each output here is the real one, checked against the rule
 * harness applies to it. A break harness already has is marked `it.fails` with
 * its issue: the marker has to come off when that is fixed.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_HISTORY } from '../src/coverage-map/results/collect.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

// ---------------------------------------------------------------------------
// VENDORED FROM HARNESS, as published in @harness-engineering/intelligence
// 0.15.2 (CLI 14.2.0). Refresh it when harness changes these rules.
//   packages/intelligence/src/adapters/canary.ts   calls, shapes, history path
//   packages/intelligence/src/guardian/schema.ts   guardian record
// ---------------------------------------------------------------------------
const HARNESS_HISTORY = 'test-results/reports/history-v2.jsonl';
const HARNESS_ANALYSES = '.harness/analyses';
const HARNESS_RECORD_SCHEMA = 'harness.guardian.diff-coverage';

const DIFF = `diff --git a/src/pay.ts b/src/pay.ts
new file mode 100644
--- /dev/null
+++ b/src/pay.ts
@@ -0,0 +1,3 @@
+export function pay(n: number) {
+  return n * 2;
+}
`;

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

/** Harness treats any non-zero exit as "canary is not usable". */
async function harnessCall(args: string[]): Promise<string> {
  const run = await invokeCanary(args, { cwd: root });
  expect(run.code).toBe(0);
  return run.stdout;
}

const strings = expect.arrayContaining([expect.any(String)]);

describe('commands harness runs', () => {
  it('version prints something, or harness calls canary degraded', async () => {
    expect((await harnessCall(['version'])).trim()).not.toBe('');
  });

  it('recommend --json is a full recommendation', async () => {
    const out = await harnessCall(['recommend', 'login e2e test', '--json']);
    expect(JSON.parse(out)).toMatchObject({
      status: 'success',
      test_type: expect.any(String),
      framework: 'playwright',
      file_extension: expect.any(String),
      reasoning: strings,
      alternatives: expect.any(Array),
    });
  });

  it('frameworks --json lists runnable frameworks', async () => {
    const { frameworks } = JSON.parse(
      await harnessCall(['frameworks', '--json']),
    ) as { frameworks: Record<string, unknown>[] };
    const vitest = frameworks.find((f) => f['name'] === 'vitest');
    expect(vitest).toMatchObject({
      languages: strings,
      file_extensions: strings,
      execution_command: expect.stringContaining('{file}'),
      ci_flags: expect.any(Array),
      status: expect.any(String),
      tier: expect.any(String),
    });
  });

  // Intense-Visions/harness-engineering#2741: harness wants a bare array.
  it.fails('review-test --json is the array harness parses', async () => {
    const file = join(root, 'weak.test.ts');
    writeFileSync(file, "test('x', () => {});\n");
    const out = await harnessCall(['review-test', file, '--json']);
    expect(Array.isArray(JSON.parse(out))).toBe(true);
  });
});

describe('files harness reads', () => {
  it('run history is where harness looks', () => {
    expect(DEFAULT_HISTORY).toBe(HARNESS_HISTORY);
  });

  async function emit(): Promise<string[]> {
    const diff = join(root, 'pr.diff');
    writeFileSync(diff, DIFF);
    await invokeCanary(
      ['guardian', 'pr-check', '--diff', diff, '--emit-analysis'],
      { cwd: root },
    );
    const dir = join(root, HARNESS_ANALYSES);
    return existsSync(dir) ? readdirSync(dir).map((f) => join(dir, f)) : [];
  }

  it('guardian records land in the folder harness reads', async () => {
    mkdirSync(join(root, '.harness'));
    expect(await emit()).toHaveLength(1);
    expect(existsSync(join(root, '.canary', 'analyses'))).toBe(false);
  });

  it('a harness config with no .harness folder still hides nothing in .canary', async () => {
    writeFileSync(join(root, 'harness.config.json'), '{}');
    expect(await emit()).toEqual([]);
    expect(existsSync(join(root, '.canary', 'analyses'))).toBe(false);
  });

  // Intense-Visions/harness-engineering#2738: harness filters on its own name.
  it.fails(
    'a guardian record carries the schema harness filters on',
    async () => {
      mkdirSync(join(root, '.harness'));
      const [record = ''] = await emit();
      const parsed = JSON.parse(readFileSync(record, 'utf8')) as object;
      expect(parsed).toHaveProperty('schema', HARNESS_RECORD_SCHEMA);
    },
  );
});
