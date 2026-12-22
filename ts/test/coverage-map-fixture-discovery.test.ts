import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { readTextOrNull } from '../src/core/fs-glob.js';
import { discover } from '../src/coverage-map/inputs/discover.js';
import { loadMarkers } from '../src/coverage-map/markers.js';
import {
  listTreeFiles,
  type GitRunner,
} from '../src/coverage-map/inputs/tree.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'monorepo',
);

// The discovery assertions read the fixture through the filesystem walk, so
// they hold in a git-archive or tarball snapshot too. Whether git honours
// .gitignore is tree.test.ts's job; here git is only cross-checked when the
// fixture sits in a checkout, and the skip says so when it does not.
const noGit: GitRunner = () => ({ status: 1, stdout: '' });
const viaGit = listTreeFiles(FIXTURE);

describe('discovery on a monorepo whose console sits outside the workspace (criteria 1, 3)', () => {
  const tree = listTreeFiles(FIXTURE, noGit);
  const found = discover(tree.files, loadMarkers(), (rel) =>
    readTextOrNull(join(FIXTURE, rel)),
  );

  it.runIf(viaGit.gitignore)(
    'lists the same files through git as through the walk (skipped outside a git checkout: git cannot list the fixture)',
    () => {
      expect(viaGit.files).toEqual(tree.files);
    },
  );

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
