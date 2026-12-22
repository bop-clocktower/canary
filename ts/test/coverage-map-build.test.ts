import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { MissingRootError, buildFromRoot } from '../src/coverage-map/build.js';
import type { CoverageMap } from '../src/coverage-map/map.js';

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
});
