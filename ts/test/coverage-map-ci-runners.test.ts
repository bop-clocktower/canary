import { describe, expect, it } from 'vitest';

import {
  scoped,
  wiredBy,
  type Scoped,
} from '../src/coverage-map/ci/runners.js';

const CONFIG = 'apps/web/playwright.config.ts';
const files = new Set([CONFIG, 'apps/web/e2e/login.spec.ts']);
const read = (rel: string): string | null =>
  rel === CONFIG ? "export default { testDir: './e2e' };" : null;
const cmd = (line: string, dir = '.') => ({ words: line.split(' '), dir });
const JOB = 'ci.yml#unit';
const PW =
  "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {\n  await page.goto('/');\n});";

describe('scoped (wildcat D5)', () => {
  it('reads the runner family, with the directory it runs in as the scope', () => {
    expect(
      scoped(cmd('vitest run', 'apps/web'), JOB, files, read),
    ).toEqual<Scoped>({
      family: 'js-unit',
      scopes: ['apps/web'],
      job: JOB,
    });
  });

  it('narrows to path-like arguments and the base of a glob', () => {
    expect(
      scoped(
        cmd('jest app/utils src/**/*.test.ts', 'console/admin'),
        JOB,
        files,
        read,
      )?.scopes,
    ).toEqual(['console/admin/app/utils', 'console/admin/src']);
  });

  it('narrows Playwright to its literal testDir, found or given', () => {
    expect(
      scoped(cmd('playwright test', 'apps/web'), JOB, files, read)?.scopes,
    ).toEqual(['apps/web/e2e']);
    expect(
      scoped(cmd(`playwright test -c ${CONFIG}`), JOB, files, read)?.scopes,
    ).toEqual(['apps/web/e2e']);
  });

  it('does not read an option value as a scope', () => {
    expect(
      scoped(
        cmd('vitest run --outputFile ./out/r.json --shard 1/2'),
        JOB,
        files,
        read,
      )?.scopes,
    ).toEqual(['.']);
  });

  it('reads a runner behind node_modules/.bin and python -m', () => {
    expect(
      scoped(cmd('node_modules/.bin/jest'), JOB, files, read)?.family,
    ).toBe('js-unit');
    expect(scoped(cmd('python -m pytest tests/'), JOB, files, read)).toEqual({
      family: 'pytest',
      scopes: ['tests'],
      job: JOB,
    });
  });

  it('returns null for a command that runs no known runner', () => {
    expect(scoped(cmd('echo hi'), JOB, files, read)).toBeNull();
  });
});

describe('wiredBy', () => {
  const runs = [
    scoped(cmd('vitest run', 'apps/web'), 'ci.yml#unit', files, read),
    scoped(cmd('playwright test', 'apps/web'), 'ci.yml#e2e', files, read),
  ].filter((r): r is Scoped => r !== null);

  it('names the job whose family and scope cover the file', () => {
    expect(
      wiredBy(
        'apps/web/lib/points.test.ts',
        "import { it } from 'vitest';",
        runs,
      ),
    ).toBe('ci.yml#unit');
    expect(wiredBy('apps/web/e2e/login.spec.ts', PW, runs)).toBe('ci.yml#e2e');
  });

  it('returns null outside every scope or for another family', () => {
    expect(wiredBy('console/admin/a.test.js', '', runs)).toBeNull();
    expect(
      wiredBy('apps/web/k6/load.js', "import http from 'k6/http';", runs),
    ).toBeNull();
  });
});
