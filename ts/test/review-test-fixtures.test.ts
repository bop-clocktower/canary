/**
 * #2096: files under `fixtures/` are test DATA, often planted defects, so
 * `review-test` and `flake-check` must not report them as the suite's own.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const PLANTED = `test('p', async ({ page }) => {\n  await page.waitForTimeout(3000);\n});\n`;
const CLEAN = `it('adds', () => {\n  expect(add(1, 2)).toBe(3);\n});\n`;

let dir: string;
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text, 'utf-8');
};

beforeEach(() => (dir = mkTmp()));
afterEach(() => rmTmp(dir));

describe.each(['review-test', 'flake-check'])('%s and fixtures/', (cmd) => {
  it.each(['fixtures', '__fixtures__'])(
    'skips a planted file under %s/ and says so',
    async (folder) => {
      put('a.test.ts', CLEAN);
      put(`${folder}/scanner/planted.spec.ts`, PLANTED);
      const res = await invokeCanary([cmd, dir]);
      expect(res.stdout).not.toContain('planted.spec.ts');
      expect(res.stdout).toContain('(1 file(s) checked)');
      expect(res.stderr).toContain('1 file(s) under fixtures/ not linted');
    },
  );

  it('still reports the same defect outside fixtures/', async () => {
    put('planted.spec.ts', PLANTED);
    const res = await invokeCanary([cmd, dir]);
    expect(res.stdout).toContain('planted.spec.ts');
  });

  it('lints a fixtures folder that is named as the path', async () => {
    put('fixtures/planted.spec.ts', PLANTED);
    const res = await invokeCanary([cmd, join(dir, 'fixtures')]);
    expect(res.stdout).toContain('planted.spec.ts');
  });

  it('abstains when every test file is a fixture', async () => {
    put('fixtures/planted.spec.ts', PLANTED);
    const res = await invokeCanary([cmd, dir]);
    expect(res.code).toBe(3);
  });
});
