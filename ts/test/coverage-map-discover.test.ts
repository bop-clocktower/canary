import { describe, expect, it } from 'vitest';

import { discover, ownerOf } from '../src/coverage-map/inputs/discover.js';
import { loadMarkers } from '../src/coverage-map/markers.js';

const TABLE = loadMarkers();
const MF = "new ModuleFederationPlugin({ name: 'admin' })";

function run(tree: Record<string, string>) {
  return discover(Object.keys(tree).sort(), TABLE, (rel) => tree[rel] ?? null);
}

describe('marker discovery (criterion 3)', () => {
  it('classifies each kind from its marker', () => {
    const found = run({
      'apps/web/next.config.mjs': '',
      'apps/site/vite.config.ts': '',
      'apps/site/index.html': '',
      'apps/app/app.json': '{"expo": {"name": "x"}}',
      'apps/rn/package.json': '{"dependencies": {"react-native": "0.76.0"}}',
      'apps/rn/android/app/build.gradle': '',
      'apps/rn/ios/Podfile': '',
      'console/admin/internals/webpack/webpack.prod.babel.js': MF,
      'services/api/serverless.yml': 'service: acme-api',
      'services/box/Dockerfile':
        'FROM node:22\nEXPOSE 3000\nCMD ["node", "s.js"]\n',
      'services/fn/vercel.json': '{"functions": {}}',
      'studio/sanity.config.ts': '',
      'packages/ui/package.json': '{"exports": "./src/index.ts"}',
      'libs/py/pyproject.toml': '',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['apps/app', 'mobile'],
      ['apps/rn', 'mobile'],
      ['apps/site', 'web'],
      ['apps/web', 'web'],
      ['console/admin', 'mfe'],
      ['libs/py', 'package'],
      ['packages/ui', 'package'],
      ['services/api', 'service'],
      ['services/box', 'service'],
      ['services/fn', 'service'],
      ['studio', 'cms'],
    ]);
    expect(found.unclassified).toEqual([]);
  });

  it('reads a bin package as cli and any other package.json as package (I4)', () => {
    const found = run({
      'tools/acme-cli/package.json':
        '{"name": "acme", "bin": {"acme": "c.js"}}',
      'packages/plain/package.json': '{"name": "plain", "private": true}',
      'apps/api/package.json': '{"scripts": {"start": "node s.js"}}',
    });
    expect(found.deployables.map((d) => [d.id, d.kind, d.markers])).toEqual([
      ['apps/api', 'package', ['package.json']],
      ['packages/plain', 'package', ['package.json']],
      ['tools/acme-cli', 'cli', ['package.json']],
    ]);
    expect(found.unclassified).toEqual([]);
  });

  it('reads only a top-level "bin" key as cli (N8)', () => {
    const found = run({
      'libs/a/package.json':
        '{"main": "i.js", "directories": {"bin": "./bin"}}',
      'libs/b/package.json': '{"main": "i.js", "scripts": {"bin": "node b"}}',
      'libs/c/package.json': '{"main": "i.js", "note": "\\"bin\\": no"}',
      'libs/d/package.json': '{ "bin": "./d.js" }',
      'libs/e/package.json': '{"bin": "./e.js", ',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['libs/a', 'package'],
      ['libs/b', 'package'],
      ['libs/c', 'package'],
      ['libs/d', 'cli'],
      ['libs/e', 'package'],
    ]);
  });

  it('lets a stronger marker win over a bin package.json', () => {
    const found = run({
      'apps/web/next.config.mjs': '',
      'apps/web/package.json': '{"bin": {"x": "x.js"}}',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['apps/web', 'web'],
    ]);
  });

  it('records the markers relative to the deployable', () => {
    const found = run({
      'console/admin/internals/webpack/webpack.prod.babel.js': MF,
    });
    expect(found.deployables).toEqual([
      {
        id: 'console/admin',
        kind: 'mfe',
        markers: ['internals/webpack/webpack.prod.babel.js'],
      },
    ]);
  });

  it('lists a directory with only an unrecognised marker as unclassified', () => {
    const found = run({
      'tools/legacy/webpack.config.js': "module.exports = { entry: './i.js' };",
      'apps/site/vite.config.ts': '',
      'apps/app/app.json': '{"name": "plain"}',
      'tools/ci/Dockerfile': 'FROM alpine\nRUN echo hi\n',
    });
    expect(found.deployables).toEqual([]);
    expect(found.unclassified).toEqual([
      { id: 'apps/app', markers: ['app.json'] },
      { id: 'apps/site', markers: ['vite.config.ts'] },
      { id: 'tools/ci', markers: ['Dockerfile'] },
      { id: 'tools/legacy', markers: ['webpack.config.js'] },
    ]);
  });

  it('makes one service from many DAG files, owned by the nearest package', () => {
    const found = run({
      'services/flows/package.json': '{"name": "flows"}',
      'services/flows/rules/a.dag.ts': '',
      'services/flows/rules/b/b.dag.ts': '',
    });
    expect(found.deployables).toEqual([
      {
        id: 'services/flows',
        kind: 'service',
        markers: ['rules/a.dag.ts', 'rules/b/b.dag.ts'],
      },
    ]);
  });

  it('prefers an app kind over package, and starts a nested deployable', () => {
    const found = run({
      'apps/web/next.config.mjs': '',
      'apps/web/package.json': '{"main": "index.js"}',
      'apps/web/docs/next.config.mjs': '',
    });
    expect(found.deployables.map((d) => [d.id, d.kind, d.markers])).toEqual([
      ['apps/web', 'web', ['next.config.mjs']],
      ['apps/web/docs', 'web', ['next.config.mjs']],
    ]);
  });

  it('does not make a bare package.json inside an app a deployable (N2)', () => {
    const found = run({
      'apps/web/next.config.js': '',
      'apps/web/e2e/package.json': '{"private": true, "devDependencies": {}}',
      'apps/web/src/esm/package.json': '{"type": "module"}',
      'apps/web/src/esm/deep/package.json': '{"type": "module"}',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['apps/web', 'web'],
    ]);
    expect(found.folded).toEqual([
      { id: 'apps/web/e2e', into: 'apps/web' },
      { id: 'apps/web/src/esm', into: 'apps/web' },
      { id: 'apps/web/src/esm/deep', into: 'apps/web' },
    ]);
  });

  it('keeps a library with main or exports under a firm root; folds only a stub (T1, probe p3)', () => {
    const found = run({
      Dockerfile: 'FROM node:22\nEXPOSE 3000\nCMD ["node", "s.js"]\n',
      'package.json': '{"name": "acme", "private": true}',
      'packages/lib/package.json': '{"name": "lib", "main": "index.js"}',
      'packages/esm/package.json': '{"name": "esm", "exports": "./x.js"}',
      'packages/stub/package.json': '{"type": "module"}',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['.', 'service'],
      ['packages/esm', 'package'],
      ['packages/lib', 'package'],
    ]);
    expect(found.folded).toEqual([{ id: 'packages/stub', into: '.' }]);
  });

  it('keeps a nested package.json with a stronger marker (N2)', () => {
    const found = run({
      'apps/web/next.config.js': '',
      'apps/web/tools/acme/package.json': '{"bin": {"acme": "c.js"}}',
      'apps/web/docs/package.json': '{"private": true}',
      'apps/web/docs/next.config.mjs': '',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['apps/web', 'web'],
      ['apps/web/docs', 'web'],
      ['apps/web/tools/acme', 'cli'],
    ]);
  });

  it('keeps named packages under a package-only root, folding a nameless stub (N2, #1988)', () => {
    const found = run({
      'package.json': '{"private": true}',
      'packages/ui/package.json': '{"name": "ui"}',
      'packages/ui/src/esm/package.json': '{"type": "module"}',
    });
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['.', 'package'],
      ['packages/ui', 'package'],
    ]);
    expect(found.folded).toEqual([
      { id: 'packages/ui/src/esm', into: 'packages/ui' },
    ]);
  });

  it('keeps a named package inside another package (#1988)', () => {
    const found = run({
      'packages/ui/package.json': '{"name": "ui"}',
      'packages/ui/icons/package.json': '{"name": "ui-icons"}',
    });
    expect(found.deployables.map((d) => d.id)).toEqual([
      'packages/ui',
      'packages/ui/icons',
    ]);
    expect(found.folded).toEqual([]);
  });

  it('classifies a single-app repo root as "."', () => {
    expect(run({ 'next.config.mjs': '' }).deployables).toEqual([
      { id: '.', kind: 'web', markers: ['next.config.mjs'] },
    ]);
  });

  it('finds nothing in a tree with no markers', () => {
    expect(run({ 'README.md': '', 'docs/a.md': '' })).toEqual({
      deployables: [],
      unclassified: [],
      folded: [],
    });
  });

  it('lists a private root package.json as an exempt package (I4)', () => {
    expect(
      run({ 'README.md': '', 'package.json': '{"private": true}' }).deployables,
    ).toEqual([{ id: '.', kind: 'package', markers: ['package.json'] }]);
  });
});

describe('ownerOf', () => {
  const ds = [
    { id: '.', kind: 'web' as const, markers: [] },
    { id: 'apps/web', kind: 'web' as const, markers: [] },
    { id: 'apps/web/docs', kind: 'web' as const, markers: [] },
  ];

  it('picks the deepest deployable holding the file', () => {
    expect(ownerOf('apps/web/docs/a.test.ts', ds)?.id).toBe('apps/web/docs');
    expect(ownerOf('apps/web/a.test.ts', ds)?.id).toBe('apps/web');
    expect(ownerOf('lib/a.test.ts', ds)?.id).toBe('.');
  });

  it('returns null outside every deployable', () => {
    expect(ownerOf('lib/a.test.ts', ds.slice(1))).toBeNull();
    expect(ownerOf('apps/webx/a.ts', ds.slice(1))).toBeNull();
  });
});
