import { describe, expect, it } from 'vitest';

import { readWorkflows, type CiJob } from '../src/coverage-map/ci/workflows.js';

const reader =
  (files: Record<string, string>) =>
  (rel: string): string | null =>
    files[rel] ?? null;

const CI = [
  'on:',
  '  pull_request:',
  '  push:',
  '    branches: [main]',
  'defaults:',
  '  run:',
  '    working-directory: apps/web',
  'jobs:',
  '  unit:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - run: pnpm test',
  '      - run: npx playwright test',
  '        working-directory: console/admin',
  '  api:',
  '    defaults:',
  '      run:',
  '        working-directory: apps/api',
  '    steps:',
  '      - run: npx jest',
].join('\n');

describe('readWorkflows (wildcat D5)', () => {
  it('reads triggered jobs and each run step with its working directory', () => {
    const files = { '.github/workflows/ci.yml': CI };
    const ci = readWorkflows(Object.keys(files), reader(files));
    expect(ci.workflows).toBe(1);
    expect(ci.jobs).toEqual<CiJob[]>([
      {
        file: '.github/workflows/ci.yml',
        job: 'unit',
        steps: [
          { run: 'pnpm test', dir: 'apps/web' },
          { run: 'npx playwright test', dir: 'console/admin' },
        ],
      },
      {
        file: '.github/workflows/ci.yml',
        job: 'api',
        steps: [{ run: 'npx jest', dir: 'apps/api' }],
      },
    ]);
    expect(ci.unreadable).toEqual([]);
  });

  it('counts jobs on other triggers apart, never as wiring', () => {
    const files = {
      '.github/workflows/manual.yml':
        'on: workflow_dispatch\njobs:\n  e2e:\n    steps:\n      - run: npx playwright test\n',
    };
    const ci = readWorkflows(Object.keys(files), reader(files));
    expect([ci.workflows, ci.jobs.length, ci.offTrigger]).toEqual([1, 0, 1]);
  });

  it('reads the string and list forms of on', () => {
    const files = {
      '.github/workflows/a.yml':
        'on: push\njobs:\n  t:\n    steps:\n      - run: jest\n',
      '.github/workflows/b.yaml':
        'on: [schedule]\njobs:\n  t:\n    steps:\n      - run: jest\n',
    };
    expect(readWorkflows(Object.keys(files), reader(files)).jobs).toHaveLength(
      2,
    );
  });

  it('treats a job or step with a literal if: false as not running', () => {
    const files = {
      '.github/workflows/ci.yml': [
        'on: push',
        'jobs:',
        '  off:',
        '    if: false',
        '    steps:',
        '      - run: npx jest',
        '  deploy:',
        "    if: '${{ false }}'",
        '    uses: ./.github/workflows/deploy.yml',
        '  unit:',
        '    steps:',
        '      - run: npx playwright test',
        '        if: false',
        '      - run: npx vitest run',
        '        if: ${{ false }}',
        '      - run: npx jest',
        "        if: github.event_name == 'push'",
      ].join('\n'),
    };
    const ci = readWorkflows(Object.keys(files), reader(files));
    expect(ci.jobs).toEqual<CiJob[]>([
      {
        file: '.github/workflows/ci.yml',
        job: 'unit',
        steps: [{ run: 'npx jest', dir: '.' }],
      },
    ]);
    expect(ci.unreadable).toEqual([]);
  });

  it('names what it cannot read: a reusable workflow, bad YAML, another CI', () => {
    const files = {
      '.github/workflows/ci.yml':
        'on: push\njobs:\n  deploy:\n    uses: ./.github/workflows/deploy.yml\n',
      '.github/workflows/broken.yml': 'jobs: [',
      '.gitlab-ci.yml': 'test:\n  script: npm test\n',
      'docs/ci.yml': 'on: push\n',
    };
    const ci = readWorkflows(Object.keys(files), reader(files));
    expect(ci.unreadable.map((u) => u.file)).toEqual([
      '.github/workflows/ci.yml#deploy',
      '.github/workflows/broken.yml',
      '.gitlab-ci.yml',
    ]);
    expect(ci.workflows).toBe(1);
  });
});
