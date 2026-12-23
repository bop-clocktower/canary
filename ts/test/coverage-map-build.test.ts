import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { MissingRootError, buildFromRoot } from '../src/coverage-map/build.js';
import type { CoverageMap } from '../src/coverage-map/map.js';
import { checkedOf } from '../src/coverage-map/report/denominator.js';
import { DEFAULT_HISTORY } from '../src/coverage-map/results/collect.js';
import { NdjsonHistoryStore } from '../src/history/ndjson-store.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'monorepo',
);

function built(runs: string[] = []): CoverageMap {
  const r = buildFromRoot(FIXTURE, { runs });
  if (r.map === null) throw new Error(r.errors.join('\n'));
  return r.map;
}

const unmapped = (m: CoverageMap): string[] =>
  m.deployables.filter((d) => !d.mapped && !d.exempt).map((d) => d.id);

describe('buildFromRoot on the monorepo fixture', () => {
  it('lists console/admin unmapped with no configuration (criterion 1)', () => {
    const m = built();
    expect(unmapped(m)).toEqual(['apps/api', 'apps/web', 'console/admin']);
    expect(m.deployables.find((d) => d.id === 'console/admin')?.kind).toBe(
      'mfe',
    );
    expect(m.journeys).toEqual([]);
    expect(m.unplaced.map((u) => [u.file, u.reason])).toEqual([
      ['apps/api/handlers/members.test.ts', 'no-journey'],
      ['apps/web/e2e/login.spec.ts', 'no-journey'],
      ['apps/web/lib/points.test.ts', 'no-journey'],
      ['console/admin/app/utils/format.test.js', 'no-journey'],
      ['packages/ui/src/button.test.tsx', 'no-journey'],
    ]);
  });

  it('takes journeys from suite features and counts what stays unplaced (criterion 4)', () => {
    const m = built(['runs/web-e2e.run.json']);
    expect(m.journeys.map((j) => [j.id, j.undeclared])).toEqual([
      ['member-login', true],
    ]);
    expect(m.journeys[0]?.cells.ui_e2e).toEqual({
      static: 'files',
      tests: 1,
    });
    expect(unmapped(m)).toEqual(['apps/api', 'console/admin']);
    expect(m.unplaced).toHaveLength(5);
    expect(m.unplaced.at(-1)).toEqual({
      file: 'apps/web/e2e/reset.spec.ts',
      title: 'member resets a password',
      reason: 'not-in-tree',
    });
  });

  it('lists the route handlers and the OpenAPI paths', () => {
    expect(
      built().endpoints.map((e) => `${e.deployable} ${e.method} ${e.path}`),
    ).toEqual([
      'apps/api GET /members',
      'apps/api POST /members',
      'apps/api GET /members/{id}',
      'apps/web GET /api/members',
      'apps/web POST /profile',
    ]);
  });

  it('throws, naming the root, when the root does not exist', () => {
    const missing = join(FIXTURE, 'no-such-root');
    expect(() => buildFromRoot(missing)).toThrow(MissingRootError);
    expect(() => buildFromRoot(missing)).toThrow(
      `coverage-map: root does not exist or is not a directory: ${missing}`,
    );
  });

  it('joins a/../b result paths to the tree and warns on one that escapes the root (N11)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
    try {
      const run = join(dir, 'r.json');
      writeFileSync(
        run,
        JSON.stringify({
          contract: 'canary.run/1',
          run: { level: 'e2e' },
          results: [
            {
              title: 'in',
              file: 'apps/api/../web/./e2e/login.spec.ts',
              features: ['member-login'],
            },
            { title: 'out', file: '../acme-other/x.spec.ts' },
          ],
        }),
      );
      const r = buildFromRoot(FIXTURE, { runs: [run] });
      if (r.map === null) throw new Error(r.errors.join('\n'));
      expect(r.warnings).toEqual([
        `${run}: 1 result file(s) escape the root (results[1] ../acme-other/x.spec.ts); reported as not in the tree`,
      ]);
      expect(r.map.unplaced.filter((u) => u.reason === 'not-in-tree')).toEqual([
        {
          file: '../acme-other/x.spec.ts',
          title: 'out',
          reason: 'not-in-tree',
        },
      ]);
      expect(
        r.map.placements.find((p) => p.file === 'apps/web/e2e/login.spec.ts')
          ?.journeys,
      ).toEqual(['member-login']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns the runs and results it read (N10)', () => {
    const r = buildFromRoot(FIXTURE, { runs: ['runs/web-e2e.run.json'] });
    expect(r.map === null ? null : r.runs).toEqual({ runs: 1, results: 2 });
    const none = buildFromRoot(FIXTURE);
    expect(none.map === null ? null : none.runs).toEqual({
      runs: 0,
      results: 0,
    });
  });

  it('returns every validation error instead of a map', () => {
    expect(buildFromRoot(FIXTURE, { runs: ['nope.json'] })).toEqual({
      map: null,
      errors: ['nope.json: not a canary.run/1 file'],
    });
  });

  it('fails validation when a journey names a deployable that was not discovered (S5)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
    try {
      const config = join(dir, 'cov.json');
      writeFileSync(
        config,
        JSON.stringify({
          schema: 'canary.coverage-config/1',
          journeys: [{ id: 'login', deployables: ['./apps/web'] }],
        }),
      );
      expect(buildFromRoot(FIXTURE, { config })).toEqual({
        map: null,
        errors: [
          `${config}: journey "login" names deployable "./apps/web", which is not a discovered deployable (discovered: ., apps/api, apps/web, console/admin, packages/ui)`,
        ],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails validation when a journey path names a listed directory (#1988)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
    try {
      const config = join(dir, 'cov.json');
      writeFileSync(
        config,
        JSON.stringify({
          schema: 'canary.coverage-config/1',
          journeys: [{ id: 'login', paths: ['apps/web/e2e'] }],
        }),
      );
      expect(buildFromRoot(FIXTURE, { config })).toEqual({
        map: null,
        errors: [
          `${config}: journey "login" path "apps/web/e2e" is a directory, which matches no file; use "apps/web/e2e/**" for every file under it`,
        ],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const GRADED = join(FIXTURE, '..', 'monorepo-graded', 'coverage.json');
  const NOW = Date.parse('2026-12-22T00:00:00Z');

  it('grades the map: --runs results, the HEAD commit and the default store (P2)', () => {
    const r = buildFromRoot(FIXTURE, {
      runs: ['runs/web-e2e.run.json'],
      nowMs: NOW,
    });
    if (r.map === null) throw new Error(r.errors.join('\n'));
    expect(r.map.journeys[0]?.graded.ui_e2e).toMatchObject({
      state: 'covered',
      fresh: 1,
    });
    expect(r.map.commit).toMatch(/^[0-9a-f]{40,64}$/);
    expect(r.map.grading.results).toMatchObject({
      rows: 2,
      fromRuns: 2,
      sources: [],
      defaultHistory: 'absent',
    });
    expect(r.map.grading.ci.workflows).toBe(0);
  });

  it('keeps a named --results file that is missing, with its error, named relative to the working directory (C6)', () => {
    const missing = join(tmpdir(), 'cm-build-missing', 'vitest.json');
    const r = buildFromRoot(FIXTURE, {
      config: GRADED,
      results: [missing],
      nowMs: NOW,
      cwd: tmpdir(),
    });
    if (r.map === null) throw new Error(r.errors.join('\n'));
    expect(r.map.grading.results.sources).toEqual([
      {
        path: 'cm-build-missing/vitest.json',
        kind: 'report',
        named: true,
        rows: 0,
        unjoinable: 0,
        undated: 0,
        error: 'not found',
      },
    ]);
    const points = r.map.journeys.find((j) => j.id === 'member-points');
    expect(points?.graded.unit).toMatchObject({
      state: 'unknown',
      source: 'results not read: cm-build-missing/vitest.json (not found)',
    });
  });

  it('fails validation on a waiver that names no journey (C7)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
    try {
      const config = join(dir, 'cov.json');
      writeFileSync(
        config,
        JSON.stringify({
          schema: 'canary.coverage-config/1',
          waivers: [
            {
              journey: 'nope',
              depth: 'unit',
              reason: 'r',
              issue: 'https://github.com/acme/app/issues/1',
            },
          ],
        }),
      );
      expect(buildFromRoot(FIXTURE, { config })).toEqual({
        map: null,
        errors: [`${config}: waivers[0] (nope unit): names no journey`],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** A scratch git repo holding `files`, every one tracked (`add -f`). */
function trackedRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cm-build-git-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  execFileSync('git', ['init', '-q'], { cwd: root, env });
  execFileSync('git', ['add', '-f', '.'], { cwd: root, env });
  return root;
}

describe('buildFromRoot on a git checkout', () => {
  it('keeps a tracked node_modules out of the map and counts it (N1, probe p2)', () => {
    const root = trackedRepo({
      'package.json': '{"name":"acme-action","main":"index.js"}',
      'node_modules/semver/package.json': '{"bin":{"semver":"bin/semver.js"}}',
      'node_modules/semver/test/semver.test.js': "test('x', () => {});",
      'node_modules/lodash/package.json': '{"main":"lodash.js"}',
    });
    try {
      const r = buildFromRoot(root);
      if (r.map === null) throw new Error(r.errors.join('\n'));
      expect(r.map.deployables.map((d) => [d.id, d.kind])).toEqual([
        ['.', 'package'],
      ]);
      expect(r.map.testFiles).toBe(0);
      expect(checkedOf(r.map)).toBe(0);
      expect(r.map.skippedTracked).toEqual([{ dir: 'node_modules', files: 3 }]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('places tests under a nested bare package.json on the app journey (N2, probe p1)', () => {
    const root = trackedRepo({
      'apps/web/next.config.js': 'module.exports = {};',
      'apps/web/e2e/package.json':
        '{"private": true, "devDependencies": {"@playwright/test": "1"}}',
      'apps/web/e2e/login.spec.ts':
        "import { test } from '@playwright/test';\ntest('a', async ({ page }) => { await page.goto('/'); });",
      'apps/web/src/esm/package.json': '{"type": "module"}',
      'apps/web/src/esm/points.test.ts':
        "import { it } from 'vitest';\nit('a', () => {});",
      '.canary/coverage.json': JSON.stringify({
        schema: 'canary.coverage-config/1',
        journeys: [{ id: 'login', deployables: ['apps/web'] }],
      }),
    });
    try {
      const r = buildFromRoot(root);
      if (r.map === null) throw new Error(r.errors.join('\n'));
      expect(r.map.deployables.map((d) => [d.id, d.kind])).toEqual([
        ['apps/web', 'web'],
      ]);
      expect(r.map.unplaced).toEqual([]);
      expect(r.map.placements.map((p) => [p.file, p.journeys])).toEqual([
        ['apps/web/e2e/login.spec.ts', ['login']],
        ['apps/web/src/esm/points.test.ts', ['login']],
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rebases history rows from the git top-level to --root; rows outside it join nothing', () => {
    const repo = trackedRepo({
      'apps/web/next.config.js': 'module.exports = {};',
      'apps/web/src/a.test.ts':
        "import { it } from 'vitest';\nit('a', () => {});",
      'apps/web/.canary/coverage.json': JSON.stringify({
        schema: 'canary.coverage-config/1',
        journeys: [{ id: 'points', name: 'Points', deployables: ['.'] }],
      }),
    });
    const root = join(repo, 'apps', 'web');
    const ids = { run_id: 'r1', suite: 'unit', repo: 'acme/app' };
    const row = (test_file: string, status: string) => ({
      ...ids,
      test_name: test_file,
      test_file,
      status,
    });
    new NdjsonHistoryStore(join(root, DEFAULT_HISTORY)).pushRun(
      {
        ...ids,
        branch: 'main',
        commit_sha: 'abc1234',
        timestamp: '2026-12-20T08:00:00+00:00',
        total: 2,
        passed: 1,
        failed: 1,
        flaky: 0,
        skipped: 0,
      },
      // The store keys from the top-level: the first row is this root's
      // src/a.test.ts; the second is a different, top-level src/a.test.ts.
      [row('apps/web/src/a.test.ts', 'passed'), row('src/a.test.ts', 'failed')],
    );
    try {
      const r = buildFromRoot(root, { nowMs: Date.parse('2026-12-22') });
      if (r.map === null) throw new Error(r.errors.join('\n'));
      expect(r.map.grading.results.rows).toBe(1);
      expect(r.map.grading.results.sources[0]?.unjoinable).toBe(1);
      expect(r.map.journeys[0]?.graded.unit).toMatchObject({
        state: 'covered',
        fresh: 1,
        failing: 0,
      });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('keeps a library under a firm root its own deployable; its test does not credit the root journey (T1, probe p3)', () => {
    const root = trackedRepo({
      Dockerfile: 'FROM node:22\nEXPOSE 3000\nCMD ["node","server.js"]\n',
      'package.json':
        '{"name":"acme","private":true,"workspaces":["packages/*"]}',
      'packages/lib/package.json': '{"name":"lib","main":"index.js"}',
      'packages/lib/src/x.test.ts':
        "import { test } from 'vitest';\ntest('x', () => {});",
      '.canary/coverage.json': JSON.stringify({
        schema: 'canary.coverage-config/1',
        journeys: [{ id: 'api', name: 'API', deployables: ['.'] }],
      }),
    });
    try {
      const r = buildFromRoot(root);
      if (r.map === null) throw new Error(r.errors.join('\n'));
      expect(r.map.deployables.map((d) => [d.id, d.kind, d.exempt])).toEqual([
        ['.', 'service', false],
        ['packages/lib', 'package', true],
      ]);
      expect(r.map.folded).toEqual([]);
      expect(r.map.unplaced).toEqual([
        { file: 'packages/lib/src/x.test.ts', reason: 'no-journey' },
      ]);
      expect(r.map.journeys.map((j) => [j.id, j.cells.unit.tests])).toEqual([
        ['api', 0],
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
