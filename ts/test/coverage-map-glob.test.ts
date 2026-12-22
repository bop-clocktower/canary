import { describe, expect, it } from 'vitest';

import {
  globError,
  globToRegExp,
  matchesAny,
  pathGlobError,
} from '../src/coverage-map/glob.js';

describe('coverage-map globs', () => {
  it.each([
    ['apps/web/e2e/**', 'apps/web/e2e/login.spec.ts', true],
    ['apps/web/e2e/**', 'apps/web/e2e/a/b.spec.ts', true],
    ['apps/web/e2e/**', 'apps/web/lib/a.test.ts', false],
    ['**/admin', 'console/admin', true],
    ['**/admin', 'admin', true],
    ['**/admin', 'console/admin/app', false],
    ['*.ts', 'a.ts', true],
    ['*.ts', 'src/a.ts', false],
    ['next.config.*', 'next.config.mjs', true],
    ['next.config.*', 'nextXconfig.mjs', false],
    ['webpack.config*', 'webpack.config.prod.js', true],
    ['a?c', 'abc', true],
    ['a?c', 'a/c', false],
    ['app/(group)/route.ts', 'app/(group)/route.ts', true],
  ] as const)('%s vs %s is %s', (glob, path, want) => {
    expect(globToRegExp(glob).test(path)).toBe(want);
  });

  it('compiles each glob once and reuses it (S9)', () => {
    expect(globToRegExp('apps/**/e2e/*.ts')).toBe(
      globToRegExp('apps/**/e2e/*.ts'),
    );
  });

  it('matchesAny is false for no globs and true when any matches', () => {
    expect(matchesAny('a.ts', [])).toBe(false);
    expect(matchesAny('a.ts', ['b.ts', '*.ts'])).toBe(true);
  });

  it.each([
    ['apps/web/**/*.{ts,tsx}', /brace/],
    ['apps/web/[0-9].ts', /bracket/],
    ['apps\\web\\*.ts', /backslash/],
    ['./apps/web/**', /leading/],
    ['/apps/web/**', /leading/],
  ])('rejects unsupported syntax in %s (I6)', (glob, why) => {
    expect(globError(glob)).toMatch(why);
  });

  it.each(['apps/web/e2e/**', '**/admin', 'a?c', 'app/(group)/route.ts'])(
    'accepts the supported dialect: %s',
    (glob) => {
      expect(globError(glob)).toBeNull();
    },
  );

  it.each(['apps/web/e2e/', 'apps/**/'])(
    'rejects a trailing / anywhere, which matches no path: %s (N6)',
    (glob) => {
      expect(globError(glob)).toMatch(/trailing \/.*use "apps\/.*\*\*"/);
    },
  );

  it.each([
    ['apps/web/e2e', 'apps/web/e2e/**'],
    ['apps/**/e2e', 'apps/**/e2e/**'],
    ['apps/web/e2e/', 'apps/web/e2e/**'],
  ])(
    'rejects a directory-style file path %s, suggesting %s (N6)',
    (glob, fix) => {
      expect(pathGlobError(glob)).toContain(`use "${fix}"`);
    },
  );

  it.each([
    'apps/web/e2e/**',
    'apps/web/e2e/*',
    'apps/web/e2e/login.spec.ts',
    'apps/**/*.spec.ts',
    'e2e/a?',
  ])('accepts a file path glob: %s (N6)', (glob) => {
    expect(pathGlobError(glob)).toBeNull();
  });

  it('still allows a literal directory where globs match directories', () => {
    expect(globError('apps/web/e2e')).toBeNull();
  });
});
