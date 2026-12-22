import { describe, expect, it } from 'vitest';

import { discover } from '../src/coverage-map/inputs/discover.js';
import type { EndpointFinder } from '../src/coverage-map/inputs/endpoints.js';
import { buildMap, type MapInputs } from '../src/coverage-map/map.js';
import { loadMarkers } from '../src/coverage-map/markers.js';
import type { Template } from '../src/coverage-map/inputs/templates.js';
import type { Journey } from '../src/coverage-map/types.js';

const TREE: Record<string, string> = {
  'apps/web/next.config.mjs': '',
  'apps/web/e2e/login.spec.ts':
    "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {});",
  'console/admin/internals/webpack/w.js': 'ModuleFederationPlugin',
  'console/admin/app/a.test.js': "test('x', () => {});",
  'packages/ui/package.json': '{"exports": "./i.js"}',
};
const FILES = Object.keys(TREE).sort();
const read = (rel: string): string | null => TREE[rel] ?? null;

function journey(id: string, over: Partial<Journey> = {}): Journey {
  return {
    id,
    name: id,
    ui: true,
    deployables: [],
    paths: [],
    sources: ['manifest'],
    template: null,
    undeclared: false,
    excluded: null,
    ...over,
  };
}

const ADMIN: Template = {
  id: 'acme:admin-console',
  source: 'x',
  match: { kinds: ['mfe'], paths: [] },
  journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
};
const BOOM: EndpointFinder = {
  name: 'boom',
  kinds: ['web'],
  find: () => {
    throw new Error('bad');
  },
};

function inputs(): MapInputs {
  return {
    files: FILES,
    gitignore: true,
    discovery: discover(FILES, loadMarkers(), read),
    journeys: [
      journey('login', { paths: ['apps/web/e2e/**'] }),
      journey('feed-ingest', { ui: false }),
    ],
    results: [
      {
        file: 'apps/web/e2e/gone.spec.ts',
        title: 'gone',
        features: ['login'],
        level: null,
      },
    ],
    templates: [ADMIN],
    extended: [],
    finders: [BOOM],
    read,
  };
}

// Each test builds its own map, so `buildMap` is invoked in the body that
// asserts on it (cassandra's annotated VAC-002 reads the body only).
describe('buildMap', () => {
  // @covers buildMap
  it('maps a deployable through a placed test, and lists the rest unmapped (criterion 1)', () => {
    const map = buildMap(inputs());
    expect(map.deployables.map((d) => [d.id, d.mapped, d.exempt])).toEqual([
      ['apps/web', true, false],
      ['console/admin', false, false],
      ['packages/ui', false, true],
    ]);
  });

  it('maps a deployable a journey lists', () => {
    const m = buildMap({
      files: FILES,
      gitignore: true,
      discovery: discover(FILES, loadMarkers(), read),
      journeys: [journey('lookup', { deployables: ['console/admin'] })],
      results: [],
      templates: [],
      extended: [],
      finders: [],
      read,
    });
    expect(m.deployables.find((d) => d.id === 'console/admin')?.mapped).toBe(
      true,
    );
  });

  it('marks a deployable an ignore glob matches, with its reason (I5)', () => {
    const m = buildMap({
      files: FILES,
      gitignore: true,
      discovery: discover(FILES, loadMarkers(), read),
      journeys: [],
      results: [],
      templates: [],
      extended: [],
      finders: [],
      read,
      ignore: [{ path: 'console/**', reason: 'Demo console' }],
    });
    expect(m.deployables.map((d) => [d.id, d.ignored])).toEqual([
      ['apps/web', null],
      ['console/admin', { path: 'console/**', reason: 'Demo console' }],
      ['packages/ui', null],
    ]);
  });

  it('marks an unclassified row an ignore glob matches, with its reason', () => {
    const files = [...FILES, 'tools/legacy/webpack.config.js'].sort();
    const m = buildMap({
      files,
      gitignore: true,
      discovery: discover(files, loadMarkers(), read),
      journeys: [],
      results: [],
      templates: [],
      extended: [],
      finders: [],
      read,
      ignore: [{ path: 'tools/**', reason: 'Retired widget' }],
    });
    expect(m.unclassified).toEqual([
      {
        id: 'tools/legacy',
        markers: ['webpack.config.js'],
        ignored: { path: 'tools/**', reason: 'Retired widget' },
      },
    ]);
  });

  // @covers buildMap
  it('lists unplaced test files and results not in the tree (criterion 4)', () => {
    const map = buildMap(inputs());
    expect(map.testFiles).toBe(2);
    expect(map.unplaced).toEqual([
      { file: 'console/admin/app/a.test.js', reason: 'no-journey' },
      {
        file: 'apps/web/e2e/gone.spec.ts',
        title: 'gone',
        reason: 'not-in-tree',
      },
    ]);
  });

  // @covers buildMap
  it('grades cells for every journey', () => {
    const map = buildMap(inputs());
    const login = map.journeys.find((j) => j.id === 'login');
    expect(login?.cells.ui_e2e).toEqual({ static: 'files', tests: 1 });
    expect(
      map.journeys.find((j) => j.id === 'feed-ingest')?.cells.ui_e2e.state,
    ).toBe('na');
  });

  // @covers buildMap
  it('records a failed finder and suggests, never applies, a matching template (criterion 19)', () => {
    const map = buildMap(inputs());
    expect(map.finderFailures).toEqual([
      { deployable: 'apps/web', finder: 'boom', error: 'bad' },
    ]);
    expect(map.suggestions).toEqual([
      {
        deployable: 'console/admin',
        kind: 'mfe',
        template: 'acme:admin-console',
      },
    ]);
    expect(map.journeys.map((j) => j.id)).toEqual(['login', 'feed-ingest']);
  });

  it('records files that overlapping journey paths credit to more than one journey (S1)', () => {
    const m = buildMap({
      files: FILES,
      gitignore: true,
      discovery: discover(FILES, loadMarkers(), read),
      journeys: [
        journey('login', { paths: ['apps/web/**'] }),
        journey('profile', { paths: ['apps/web/e2e/*.spec.ts'] }),
      ],
      results: [],
      templates: [],
      extended: [],
      finders: [],
      read,
    });
    expect(m.overlaps).toEqual([
      { file: 'apps/web/e2e/login.spec.ts', journeys: ['login', 'profile'] },
    ]);
    expect(buildMap(inputs()).overlaps).toEqual([]);
  });

  it('lists unrecognised levels of a file placed at its known ones (S3)', () => {
    const file = 'apps/web/e2e/login.spec.ts';
    const result = (level: string) => ({
      file,
      title: level,
      features: ['login'],
      level,
    });
    const m = buildMap({
      ...inputs(),
      results: [result('e2e'), result('smoke')],
    });
    expect(m.placements.find((p) => p.file === file)?.depths).toEqual([
      'ui_e2e',
    ]);
    expect(m.unrecognisedLevels).toEqual([{ file, levels: ['smoke'] }]);
    expect(buildMap(inputs()).unrecognisedLevels).toEqual([]);
  });

  it('counts the files each journey path and the rows each ignore rule matched (N5, N6)', () => {
    const m = buildMap({
      ...inputs(),
      journeys: [
        journey('login', {
          paths: ['apps/web/e2e/**', 'apps/web/e2e/checkout/**'],
        }),
      ],
      ignore: [
        { path: 'console/**', reason: 'Demo console' },
        { path: 'examples/**', reason: 'Examples' },
      ],
    });
    expect(m.pathMatches).toEqual([
      { journey: 'login', path: 'apps/web/e2e/**', files: 1 },
      { journey: 'login', path: 'apps/web/e2e/checkout/**', files: 0 },
    ]);
    expect(m.ignoreMatches).toEqual([
      { path: 'console/**', reason: 'Demo console', rows: 1 },
      { path: 'examples/**', reason: 'Examples', rows: 0 },
    ]);
  });

  it('lists test files inside an ignored directory as ignored, not unplaced (N5)', () => {
    const files = [
      ...FILES,
      'tools/legacy/webpack.config.js',
      'tools/legacy/w.test.js',
    ].sort();
    const tree: Record<string, string> = {
      ...TREE,
      'tools/legacy/w.test.js': "test('x', () => {});",
    };
    const r = (rel: string): string | null => tree[rel] ?? null;
    const rule = { path: 'console/**', reason: 'Demo console' };
    const tools = { path: 'tools/**', reason: 'Retired widget' };
    const m = buildMap({
      ...inputs(),
      files,
      read: r,
      discovery: discover(files, loadMarkers(), r),
      results: [],
      ignore: [rule, tools],
    });
    expect(m.unplaced).toEqual([]);
    expect(m.ignoredTests).toEqual([
      { file: 'console/admin/app/a.test.js', ignored: rule },
      { file: 'tools/legacy/w.test.js', ignored: tools },
    ]);
    expect(m.testFiles).toBe(3);
  });
});
