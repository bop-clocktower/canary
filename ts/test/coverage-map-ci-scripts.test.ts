import { describe, expect, it } from 'vitest';

import {
  expand,
  packagesOf,
  type Pkg,
} from '../src/coverage-map/ci/scripts.js';
import { commandsOf } from '../src/coverage-map/ci/shell.js';

const TREE: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'acme-monorepo',
    scripts: {
      test: 'turbo run test',
      'test:e2e': 'pnpm --filter @acme/web e2e',
    },
  }),
  'apps/web/package.json': JSON.stringify({
    name: '@acme/web',
    scripts: {
      test: 'vitest run',
      e2e: 'playwright test',
      loop: 'pnpm loop',
    },
  }),
  'console/admin/package.json': JSON.stringify({
    name: 'acme-admin-console',
    scripts: { test: 'jest' },
  }),
  'packages/ui/package.json': JSON.stringify({ name: '@acme/ui' }),
  'broken/package.json': '{ not json',
};
const pkgs: Pkg[] = packagesOf(Object.keys(TREE), (rel) => TREE[rel] ?? null);
const run = (line: string, dir = '.') =>
  commandsOf(line, dir).flatMap((c) => expand(c, pkgs));
const VITEST = { words: ['vitest', 'run'], dir: 'apps/web' };
const JEST = { words: ['jest'], dir: 'console/admin' };

describe('package scripts (wildcat D5)', () => {
  it('lists each parseable package.json with its directory and name', () => {
    expect(pkgs.map((p) => [p.dir, p.name])).toEqual([
      ['.', 'acme-monorepo'],
      ['apps/web', '@acme/web'],
      ['console/admin', 'acme-admin-console'],
      ['packages/ui', '@acme/ui'],
    ]);
  });

  it('expands pnpm test through turbo into every workspace package script', () => {
    expect(run('pnpm test')).toEqual([VITEST, JEST]);
  });

  it.each([
    [
      'pnpm run test:e2e',
      '.',
      [{ words: ['playwright', 'test'], dir: 'apps/web' }],
    ],
    ['npm --prefix console/admin test', '.', [JEST]],
    ['npm -w @acme/web run test', '.', [VITEST]],
    ['yarn workspace acme-admin-console test', '.', [JEST]],
    ['pnpm -r test', '.', [VITEST, JEST]],
    ['npx lerna run test --scope acme-admin-console', '.', [JEST]],
    ['nx run-many -t test -p @acme/web', '.', [VITEST]],
    ['npm test', 'apps/web/src', [VITEST]],
    ['pnpm vitest run', 'apps/web', [VITEST]],
  ] as const)('%s (in %s)', (line, dir, want) => {
    expect(run(line, dir)).toEqual(want);
  });

  it.each([
    ['pnpm -C apps/web vitest run'],
    ['pnpm --dir=apps/web vitest run'],
    ['pnpm --filter @acme/web vitest run'],
    ['pnpm -F ./apps/web vitest run'],
    ['yarn --cwd apps/web vitest run'],
  ] as const)(
    'runs a bare binary where %s points, not where it was typed',
    (line) => {
      expect(run(line)).toEqual([VITEST]);
    },
  );

  it('runs a bare binary in each package a filter selects', () => {
    expect(run('pnpm --filter "@acme/*" vitest run')).toEqual([
      VITEST,
      { words: ['vitest', 'run'], dir: 'packages/ui' },
    ]);
  });

  it('runs nothing for a script that does not exist', () => {
    expect(run('npm run missing')).toEqual([]);
  });

  it('stops a script that calls itself', () => {
    expect(run('pnpm loop', 'apps/web')).toEqual([
      { words: ['pnpm', 'loop'], dir: 'apps/web' },
    ]);
  });
});
