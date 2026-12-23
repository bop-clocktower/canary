/**
 * Which files a directory scan reads (#1362): what git ignores, and a second
 * checkout nested in the tree, are not this repo's tests.
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  collectTestFiles,
  collectTestFilesAndLinks,
} from '../src/core/test-files.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canary-walk-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(path: string, text = ''): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

const git = (...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });

const names = (paths: string[], from = root) =>
  paths.map((p) => relative(from, p).split('\\').join('/'));

describe('collectTestFiles', () => {
  it('leaves out gitignored files and directories', () => {
    git('init', '-q');
    put('.gitignore', 'generated/\nscratch.test.ts\n');
    put('a.test.ts');
    put('sub/b.test.ts');
    put('generated/deep/c.test.ts');
    put('scratch.test.ts');
    expect(names(collectTestFiles(root))).toEqual([
      'a.test.ts',
      'sub/b.test.ts',
    ]);
  });

  it('keeps a tracked file even when a pattern matches it', () => {
    git('init', '-q');
    put('.gitignore', 'generated/\n');
    put('generated/kept.test.ts');
    put('generated/dropped.test.ts');
    git('add', '-f', 'generated/kept.test.ts');
    expect(names(collectTestFiles(root))).toEqual(['generated/kept.test.ts']);
  });

  it('applies the rules when the scan starts in a subdirectory', () => {
    git('init', '-q');
    put('.gitignore', '/sub/out/\n');
    put('sub/a.test.ts');
    put('sub/out/b.test.ts');
    expect(names(collectTestFiles(join(root, 'sub')))).toEqual([
      'sub/a.test.ts',
    ]);
  });

  it('scans an ignored directory that was asked for by name', () => {
    git('init', '-q');
    put('.gitignore', 'generated/\n');
    put('generated/a.test.ts');
    put('generated/sub/b.test.ts');
    expect(names(collectTestFiles(join(root, 'generated')))).toEqual([
      'generated/a.test.ts',
      'generated/sub/b.test.ts',
    ]);
  });

  it('leaves out a nested checkout, and names it', () => {
    put('a.test.ts');
    put('nested/.git', 'gitdir: elsewhere\n');
    put('nested/a.test.ts');
    const nested: string[] = [];
    const files = collectTestFiles(root, (dir) => nested.push(dir));
    expect(names(files)).toEqual(['a.test.ts']);
    expect(names(nested)).toEqual(['nested']);
  });

  it('scans a checkout that is itself the root', () => {
    put('.git', 'gitdir: elsewhere\n');
    put('a.test.ts');
    expect(names(collectTestFiles(root))).toEqual(['a.test.ts']);
  });

  it('still walks a tree that is not a git repository', () => {
    put('.gitignore', 'a.test.ts\n');
    put('a.test.ts');
    expect(names(collectTestFiles(root))).toEqual(['a.test.ts']);
  });
});

describe('collectTestFilesAndLinks', () => {
  it('still sees ignored and nested files, because it asks what exists', () => {
    // #1561: a file missing here is read as DELETED and its history retired.
    git('init', '-q');
    put('.gitignore', 'generated/\n');
    put('generated/a.test.ts');
    put('nested/.git', 'gitdir: elsewhere\n');
    put('nested/b.test.ts');
    expect(names(collectTestFilesAndLinks(root))).toEqual([
      'generated/a.test.ts',
      'nested/b.test.ts',
    ]);
  });
});

/**
 * `core.fsmonitor` names a program git runs, so a scanned repository must not
 * get to choose one: scanning would be code execution.
 */
describe('a scanned repository cannot run its own command', () => {
  const plant = (repo: string): string => {
    const marker = join(root, 'fsmonitor-ran');
    const script = join(root, 'monitor.sh');
    writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
    execFileSync('git', ['-C', repo, 'config', 'core.fsmonitor', script]);
    return marker;
  };

  it('in its own config', () => {
    git('init', '-q');
    put('a.test.ts');
    git('add', 'a.test.ts');
    const marker = plant(root);
    expect(names(collectTestFiles(root))).toEqual(['a.test.ts']);
    expect(existsSync(marker)).toBe(false);
  });

  it('in a bare repository committed as plain files', () => {
    const bare = join(root, 'bare');
    execFileSync('git', ['init', '-q', '--bare', bare]);
    put('bare/a.test.ts');
    for (const [key, value] of [
      ['core.bare', 'false'],
      ['core.worktree', bare],
    ] as const)
      execFileSync('git', ['-C', bare, 'config', key, value]);
    execFileSync('git', ['-C', bare, 'add', 'a.test.ts']);
    const marker = plant(bare);
    expect(names(collectTestFiles(bare))).toEqual(['bare/a.test.ts']);
    expect(existsSync(marker)).toBe(false);
  });

  it('through a partial clone that fetches a missing .gitignore', () => {
    git('init', '-q');
    put('a.test.ts');
    put('sub/b.test.ts'); // git reads ignore rules only on meeting a directory
    put('.gitignore', 'generated/\n');
    git('add', '.');
    const blob = String(git('rev-parse', ':.gitignore')).trim();
    git('update-index', '--skip-worktree', '.gitignore');
    rmSync(join(root, '.gitignore'));
    rmSync(join(root, '.git/objects', blob.slice(0, 2), blob.slice(2)), {
      force: true,
    });
    const marker = join(root, 'ssh-ran');
    for (const [key, value] of [
      ['core.repositoryformatversion', '1'],
      ['extensions.partialClone', 'origin'],
      ['remote.origin.url', 'ssh://host.invalid/repo'],
      ['remote.origin.promisor', 'true'],
      ['remote.origin.partialclonefilter', 'blob:none'],
      ['core.sshCommand', `touch '${marker}'; false`],
    ] as const)
      git('config', key, value);
    expect(names(collectTestFiles(root))).toEqual([
      'a.test.ts',
      'sub/b.test.ts',
    ]);
    expect(existsSync(marker)).toBe(false);
  });
});
