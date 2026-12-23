// The directory walk savant and blackhawk share (#1362): what git ignores, and
// a second checkout nested in the tree, are not this repo's tests.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import * as blackhawk from '../claude-code/blackhawk/scripts/scanner.mjs';
import * as savant from '../claude-code/savant/scripts/scanner.mjs';
import { walkSourceFiles } from '../lib/source-walk.mjs';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'source-walk-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function put(name: string, text = ''): void {
  const full = path.join(root, name);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}
const git = (...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
const names = (paths: string[]) =>
  paths.map((p) => path.relative(root, p).split(path.sep).join('/'));

describe.each([
  ['savant', savant],
  ['blackhawk', blackhawk],
] as const)('%s scanPaths', (_name, scanner) => {
  it('counts a test once when a gitignored worktree holds a copy', () => {
    git('init', '-q');
    put('.gitignore', 'worktrees/\n');
    put('a.test.ts');
    put('worktrees/w1/a.test.ts');
    const r = scanner.scanPaths([root]);
    expect(r.filesScanned).toBe(1);
    expect(r.nestedRepos).toEqual([]);
  });

  it('leaves out a nested checkout git does not ignore, and names it', () => {
    git('init', '-q');
    put('a.test.ts');
    put('nested/.git', 'gitdir: elsewhere\n');
    put('nested/a.test.ts');
    const r = scanner.scanPaths([root]);
    expect(r.filesScanned).toBe(1);
    expect(names(r.nestedRepos)).toEqual(['nested']);
  });
});

describe('walkSourceFiles', () => {
  it('keeps a tracked file even when a pattern matches it', () => {
    git('init', '-q');
    put('.gitignore', 'out/\n');
    put('out/kept.ts');
    put('out/dropped.ts');
    git('add', '-f', 'out/kept.ts');
    const { files } = walkSourceFiles(root, new Set(['.git']));
    expect(names(files)).toEqual(['.gitignore', 'out/kept.ts']);
  });

  it('walks an ignored directory that was asked for by name', () => {
    git('init', '-q');
    put('.gitignore', 'out/\n');
    put('out/a.ts');
    const { files } = walkSourceFiles(path.join(root, 'out'), new Set());
    expect(names(files)).toEqual(['out/a.ts']);
  });

  it('walks a tree that is not a git repository', () => {
    put('.gitignore', 'a.ts\n');
    put('a.ts');
    const { files } = walkSourceFiles(root, new Set());
    expect(names(files)).toEqual(['.gitignore', 'a.ts']);
  });
});

/**
 * `core.fsmonitor` names a program git runs, so a scanned repository must not
 * get to choose one: scanning would be code execution.
 */
describe('a scanned repository cannot run its own command', () => {
  const testsIn = (dir: string) =>
    walkSourceFiles(dir, new Set(['hooks'])).files.filter((f) =>
      f.endsWith('.test.ts'),
    );
  const plant = (repo: string): string => {
    const marker = path.join(root, 'fsmonitor-ran');
    const script = path.join(root, 'monitor.sh');
    fs.writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
    execFileSync('git', ['-C', repo, 'config', 'core.fsmonitor', script]);
    return marker;
  };

  it('in its own config', () => {
    git('init', '-q');
    put('a.test.ts');
    git('add', 'a.test.ts');
    const marker = plant(root);
    expect(names(testsIn(root))).toEqual(['a.test.ts']);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('in a bare repository committed as plain files', () => {
    const bare = path.join(root, 'bare');
    execFileSync('git', ['init', '-q', '--bare', bare]);
    put('bare/a.test.ts');
    for (const [key, value] of [
      ['core.bare', 'false'],
      ['core.worktree', bare],
    ] as const)
      execFileSync('git', ['-C', bare, 'config', key, value]);
    execFileSync('git', ['-C', bare, 'add', 'a.test.ts']);
    const marker = plant(bare);
    expect(names(testsIn(bare))).toEqual(['bare/a.test.ts']);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('through a partial clone that fetches a missing .gitignore', () => {
    git('init', '-q');
    put('a.test.ts');
    put('sub/b.test.ts'); // git reads ignore rules only on meeting a directory
    put('.gitignore', 'generated/\n');
    git('add', '.');
    const blob = String(git('rev-parse', ':.gitignore')).trim();
    git('update-index', '--skip-worktree', '.gitignore');
    fs.rmSync(path.join(root, '.gitignore'));
    fs.rmSync(
      path.join(root, '.git/objects', blob.slice(0, 2), blob.slice(2)),
      {
        force: true,
      },
    );
    const marker = path.join(root, 'ssh-ran');
    for (const [key, value] of [
      ['core.repositoryformatversion', '1'],
      ['extensions.partialClone', 'origin'],
      ['remote.origin.url', 'ssh://host.invalid/repo'],
      ['remote.origin.promisor', 'true'],
      ['remote.origin.partialclonefilter', 'blob:none'],
      ['core.sshCommand', `touch '${marker}'; false`],
    ] as const)
      git('config', key, value);
    expect(names(testsIn(root))).toEqual(['a.test.ts', 'sub/b.test.ts']);
    expect(fs.existsSync(marker)).toBe(false);
  });
});
