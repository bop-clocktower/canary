'use strict';
// #2086: npmjs.com/package/canary-test-cli said "This package does not have a
// README" and "Keywords: none". npm only ships a README/LICENSE found in the
// package directory (npm/), and both live at the repo root. `prepack` stages
// byte-identical copies (scripts/stage-package-docs.mjs), so the root files
// stay the single source and the copies are gitignored.
//
// npm runs `prepack` on both `npm pack` and `npm publish`. This test runs the
// same script through `npm run prepack`, then asks npm's own packlist (the
// call `npm pack` makes after its lifecycle scripts) which files would ship.
// It does not run `npm pack` itself: npm 10's pack runs `prepare` even under
// --ignore-scripts, and that rebuilds dist/ while sibling test files load it.
// If npm's bundled packlist cannot be located the test is skipped with the
// reason named, never passed. The Doctor job in dogfood.yml lists a real
// packed tarball, so the full lifecycle is checked there.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PKG_DIR = path.join(__dirname, '..', '..');
const REPO_ROOT = path.join(PKG_DIR, '..');
const DOCS = ['README.md', 'LICENSE'];
const pkg = require('../../package.json');

function npm(args) {
  return execFileSync('npm', args, {
    cwd: PKG_DIR,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
}

function locateNpmPacklist() {
  try {
    const lib = path.join(npm(['root', '-g']).trim(), 'npm', 'node_modules');
    const arborist = path.join(lib, '@npmcli', 'arborist');
    const packlist = path.join(lib, 'npm-packlist');
    return fs.existsSync(arborist) && fs.existsSync(packlist)
      ? { Arborist: require(arborist), packlist: require(packlist) }
      : null;
  } catch {
    return null;
  }
}

const npmPack = locateNpmPacklist();

test(
  'the packed file list has the root README.md and LICENSE, byte-identical',
  {
    skip: npmPack
      ? false
      : 'npm-bundled @npmcli/arborist + npm-packlist not found via `npm root -g`',
  },
  async (t) => {
    t.after(() => npm(['run', '--silent', 'postpack']));
    npm(['run', '--silent', 'prepack']);
    const tree = await new npmPack.Arborist({ path: PKG_DIR }).loadActual();
    const packed = await npmPack.packlist(tree, { path: PKG_DIR });
    for (const doc of DOCS) {
      assert.ok(
        packed.includes(doc),
        `${doc} missing from: ${packed.join(', ')}`,
      );
      assert.ok(
        fs
          .readFileSync(path.join(PKG_DIR, doc))
          .equals(fs.readFileSync(path.join(REPO_ROOT, doc))),
        `npm/${doc} differs from the repo-root ${doc}`,
      );
    }
  },
);

test('prepack and postpack run the docs staging script', () => {
  // `npm pack` and `npm publish` both run these; release.yml publishes with
  // plain `npm publish`, so the copy runs on the release path too.
  assert.equal(pkg.scripts.prepack, 'node scripts/stage-package-docs.mjs');
  assert.equal(
    pkg.scripts.postpack,
    'node scripts/stage-package-docs.mjs --clean',
  );
});

test('postpack removes the staged copies', () => {
  npm(['run', '--silent', 'prepack']);
  npm(['run', '--silent', 'postpack']);
  for (const doc of DOCS) {
    assert.equal(fs.existsSync(path.join(PKG_DIR, doc)), false, doc);
  }
});

test('the staged copies are gitignored, so they cannot be committed and drift', (t) => {
  let out;
  try {
    out = execFileSync(
      'git',
      ['check-ignore', '--no-index', ...DOCS.map((d) => `npm/${d}`)],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
  } catch (err) {
    if (err.status === 1)
      assert.fail('npm/README.md or npm/LICENSE is not ignored');
    t.skip('not a git checkout');
    return;
  }
  assert.deepEqual(out.trim().split('\n'), ['npm/README.md', 'npm/LICENSE']);
});

test('keywords is a non-empty array of non-empty strings', () => {
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.length > 0);
  for (const k of pkg.keywords) assert.ok(typeof k === 'string' && k.length);
});

test('repository has no directory, so README links resolve at the repo root', () => {
  // The README is the root one: its relative links (docs/assets/…) point at
  // the repo root. `directory: "npm"` would make npmjs.com resolve them under
  // npm/, where they 404.
  assert.equal(pkg.repository.directory, undefined);
  assert.match(pkg.homepage, /^https:\/\/github\.com\/bop-clocktower\/canary/);
  assert.match(
    pkg.bugs.url,
    /^https:\/\/github\.com\/bop-clocktower\/canary\/issues/,
  );
});
