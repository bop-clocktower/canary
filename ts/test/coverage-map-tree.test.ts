import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  headCommit,
  isDirectory,
  listTreeFiles,
  rootPrefix,
} from '../src/coverage-map/inputs/tree.js';

let dir = '';
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(files: Record<string, string>): string {
  dir = mkdtempSync(join(tmpdir(), 'cm-tree-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}

function gitInit(root: string): void {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  execFileSync('git', ['init', '-q'], { cwd: root, env });
}

describe('listTreeFiles (wildcat D6)', () => {
  it('honours .gitignore in a git checkout and skips build and vendored dirs', () => {
    const root = write({
      '.gitignore': 'ignored/\n',
      'apps/web/next.config.mjs': '',
      'ignored/next.config.mjs': '',
      'node_modules/x/next.config.js': '',
      'vendor/y/next.config.js': '',
      'console/admin/package.json': '{}',
    });
    gitInit(root);
    const tree = listTreeFiles(root);
    expect(tree.gitignore).toBe(true);
    expect(tree.files).toEqual([
      '.gitignore',
      'apps/web/next.config.mjs',
      'console/admin/package.json',
    ]);
  });

  it('keeps tracked files in a directory named like build output (I3)', () => {
    const root = write({
      'packages/build/package.json': '{"main":"i.js"}',
      'services/out/serverless.yml': '',
      'dist/stray.js': '',
    });
    gitInit(root);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
    );
    execFileSync('git', ['add', 'packages', 'services'], { cwd: root, env });
    expect(listTreeFiles(root).files).toEqual([
      'packages/build/package.json',
      'services/out/serverless.yml',
    ]);
  });

  it('skips tracked dependency dirs, counting them by name (N1)', () => {
    const root = write({
      'package.json': '{"main":"i.js"}',
      'node_modules/semver/package.json': '{"bin":{"semver":"b.js"}}',
      'node_modules/lodash/package.json': '{"main":"l.js"}',
      'apps/go/vendor/x/go.mod': '',
      'third_party/y/BUILD': '',
      'web/bower_components/z/bower.json': '{}',
      'packages/build/package.json': '{"main":"i.js"}',
      'apps/go/go.mod': 'module acme/go\n',
    });
    gitInit(root);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
    );
    execFileSync('git', ['add', '-f', '.'], { cwd: root, env });
    const tree = listTreeFiles(root);
    expect(tree.files).toEqual([
      'apps/go/go.mod',
      'package.json',
      'packages/build/package.json',
    ]);
    expect(tree.skippedTracked).toEqual([
      { dir: 'bower_components', files: 1 },
      { dir: 'node_modules', files: 2 },
      { dir: 'third_party', files: 1 },
      { dir: 'vendor', files: 1 },
    ]);
  });

  it('reports no skipped tracked files when none sit in a dependency dir', () => {
    const root = write({ 'a/next.config.mjs': '', 'node_modules/x/i.js': '' });
    gitInit(root);
    expect(listTreeFiles(root).skippedTracked).toEqual([]);
  });

  it('falls back to a walk and says .gitignore was not applied', () => {
    const root = write({
      '.gitignore': 'ignored/\n',
      'apps/web/next.config.mjs': '',
      'ignored/next.config.mjs': '',
      'dist/next.config.js': '',
    });
    const tree = listTreeFiles(root, () => ({ status: 128, stdout: '' }));
    expect(tree.gitignore).toBe(false);
    expect(tree.files).toEqual([
      '.gitignore',
      'apps/web/next.config.mjs',
      'ignored/next.config.mjs',
    ]);
  });

  it('ignores a GIT_DIR inherited from a hook', () => {
    const root = write({ 'a/next.config.mjs': '' });
    gitInit(root);
    const saved = process.env.GIT_DIR;
    process.env.GIT_DIR = join(tmpdir(), 'cm-not-a-repo');
    try {
      expect(listTreeFiles(root).files).toEqual(['a/next.config.mjs']);
    } finally {
      if (saved === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = saved;
    }
  });

  it('keeps a first-party dir named vendor or third_party away from a package root (#1988)', () => {
    const root = write({
      'package.json': '{"name":"acme"}',
      'apps/vendor/next.config.mjs': '',
      'apps/vendor/lib/a.test.ts': '',
      'services/third_party/serverless.yml': '',
      'vendor/lib/x.js': '',
    });
    gitInit(root);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
    );
    execFileSync('git', ['add', '-f', '.'], { cwd: root, env });
    const tree = listTreeFiles(root);
    expect(tree.files).toEqual([
      'apps/vendor/lib/a.test.ts',
      'apps/vendor/next.config.mjs',
      'package.json',
      'services/third_party/serverless.yml',
    ]);
    expect(tree.skippedTracked).toEqual([{ dir: 'vendor', files: 1 }]);
  });

  it('applies the same vendored-dir rule when it falls back to a walk (#1988)', () => {
    const root = write({
      'package.json': '{}',
      'vendor/x/a.js': '',
      'apps/vendor/next.config.mjs': '',
    });
    const tree = listTreeFiles(root, () => ({ status: 128, stdout: '' }));
    expect(tree.files).toEqual(['apps/vendor/next.config.mjs', 'package.json']);
  });
});

describe('headCommit', () => {
  it('reads HEAD, or null when git fails or prints no sha', () => {
    const sha = 'a'.repeat(40);
    expect(headCommit('.', () => ({ status: 0, stdout: `${sha}\n` }))).toBe(
      sha,
    );
    expect(headCommit('.', () => ({ status: 128, stdout: '' }))).toBeNull();
    expect(headCommit('.', () => ({ status: 0, stdout: 'HEAD\n' }))).toBeNull();
  });
});

describe('rootPrefix', () => {
  it('reads the root under the git top-level, or "" when git fails', () => {
    const asked: string[][] = [];
    const git = (args: string[]) => {
      asked.push(args);
      return { status: 0, stdout: 'apps/web/\n' };
    };
    expect(rootPrefix('.', git)).toBe('apps/web/');
    expect(asked).toEqual([['rev-parse', '--show-prefix']]);
    expect(rootPrefix('.', () => ({ status: 128, stdout: 'x' }))).toBe('');
  });
});

describe('isDirectory', () => {
  it('is true only for an existing directory', () => {
    const root = write({ 'a.txt': 'x' });
    expect(isDirectory(root)).toBe(true);
    expect(isDirectory(join(root, 'a.txt'))).toBe(false);
    expect(isDirectory(join(root, 'missing'))).toBe(false);
  });
});
