import { describe, expect, it } from 'vitest';

import { wireFiles, type Wiring } from '../src/coverage-map/ci/wired.js';

const PW =
  "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {\n  await page.goto('/');\n});";
const TREE: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'acme-monorepo',
    scripts: { test: 'turbo run test' },
  }),
  'apps/web/package.json': JSON.stringify({
    name: '@acme/web',
    scripts: { test: 'vitest run' },
  }),
  'apps/web/playwright.config.ts': "export default { testDir: './e2e' };",
  'apps/web/lib/points.test.ts':
    "import { it } from 'vitest';\nit('x', () => {});",
  'apps/web/e2e/login.spec.ts': PW,
  'console/admin/package.json': JSON.stringify({
    name: 'acme-admin-console',
    scripts: { test: 'jest' },
  }),
  'console/admin/app/utils/format.test.js': "test('x', () => {});",
  'console/admin/e2e/lookup.spec.ts': PW,
  '.github/workflows/ci.yml': [
    'on: [pull_request, push]',
    'jobs:',
    '  unit:',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - run: pnpm install',
    '      - run: pnpm test',
    '  e2e:',
    '    defaults:',
    '      run:',
    '        working-directory: apps/web',
    '    steps:',
    '      - run: npx playwright test',
  ].join('\n'),
  '.github/workflows/manual.yml':
    'on: workflow_dispatch\njobs:\n  admin-e2e:\n    steps:\n      - run: cd console/admin && npx playwright test\n',
};
const TESTS = [
  'apps/web/lib/points.test.ts',
  'apps/web/e2e/login.spec.ts',
  'console/admin/app/utils/format.test.js',
  'console/admin/e2e/lookup.spec.ts',
];
const read = (rel: string): string | null => TREE[rel] ?? null;

describe('wireFiles (wildcat D5)', () => {
  const w: Wiring = wireFiles(TESTS, Object.keys(TREE), read);

  it('wires a file a triggered job runs, through package scripts and turbo', () => {
    expect([...w.byFile]).toEqual([
      ['apps/web/lib/points.test.ts', '.github/workflows/ci.yml#unit'],
      ['apps/web/e2e/login.spec.ts', '.github/workflows/ci.yml#e2e'],
      [
        'console/admin/app/utils/format.test.js',
        '.github/workflows/ci.yml#unit',
      ],
    ]);
  });

  it('leaves a file only a workflow_dispatch job runs unwired, and counts that job apart', () => {
    expect(w.byFile.has('console/admin/e2e/lookup.spec.ts')).toBe(false);
    expect(w.summary).toEqual({
      workflows: 2,
      jobs: 2,
      offTrigger: 1,
      unreadable: [],
      wiredFiles: 3,
    });
  });

  it('lists another CI system as unreadable', () => {
    const files = [...Object.keys(TREE), '.gitlab-ci.yml'];
    expect(wireFiles(TESTS, files, read).summary.unreadable).toEqual([
      {
        file: '.gitlab-ci.yml',
        reason: 'another CI system; only GitHub Actions workflows are read',
      },
    ]);
  });
});
