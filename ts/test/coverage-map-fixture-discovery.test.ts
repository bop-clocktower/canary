import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { readTextOrNull } from '../src/core/fs-glob.js';
import { discover } from '../src/coverage-map/discover.js';
import { loadMarkers } from '../src/coverage-map/markers.js';
import { listTreeFiles } from '../src/coverage-map/tree.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'monorepo',
);

describe('discovery on a monorepo whose console sits outside the workspace (criteria 1, 3)', () => {
  const tree = listTreeFiles(FIXTURE);
  const found = discover(tree.files, loadMarkers(), (rel) =>
    readTextOrNull(join(FIXTURE, rel)),
  );

  it('reads the tree through git, so .gitignore applies', () => {
    expect(tree.gitignore).toBe(true);
  });

  it('has a workspace config that does not list console/', () => {
    expect(readTextOrNull(join(FIXTURE, 'pnpm-workspace.yaml'))).not.toMatch(
      /console/,
    );
  });

  it('finds every deployable, the console MFE included', () => {
    expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
      ['.', 'package'],
      ['apps/api', 'service'],
      ['apps/web', 'web'],
      ['console/admin', 'mfe'],
      ['packages/ui', 'package'],
    ]);
  });

  it('lists the unrecognised webpack directory as unclassified', () => {
    expect(found.unclassified).toEqual([
      { id: 'tools/legacy-widget', markers: ['webpack.config.js'] },
    ]);
  });
});
