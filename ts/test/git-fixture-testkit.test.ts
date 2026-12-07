/**
 * Contract tests for `git-fixture-testkit.ts` (#1243, #1245).
 *
 * The testkit replaces a per-test `beforeEach` that spawned several `git`
 * processes with one build in `beforeAll` plus a file copy per test. That swap
 * is only safe if each copy is still a whole, independent repository: the
 * suites that use it commit, branch, push and add worktrees inside their copy,
 * and a write leaking into the template or into a sibling copy would make test
 * order matter. These tests pin exactly that.
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  GIT_TEMPLATE_BUILD_TIMEOUT_MS,
  QUIET_GIT_CONFIG,
  buildGitTemplate,
  copyGitTemplate,
  removeGitFixture,
  useQuietFixtureGit,
  writeQuietGitConfig,
} from './git-fixture-testkit.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf-8' },
  ).trim();
}

let template: string;
let head: string;

beforeAll(() => {
  template = buildGitTemplate('git-fixture-testkit-', (dir) => {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'c1');
    head = git(dir, 'rev-parse', 'HEAD');
  });
}, GIT_TEMPLATE_BUILD_TIMEOUT_MS);

afterAll(() => removeGitFixture(template));

describe('copyGitTemplate', () => {
  it('yields a working repository at the template HEAD with a clean tree', () => {
    const copy = copyGitTemplate(template, 'git-fixture-copy-');
    try {
      expect(copy).not.toBe(template);
      expect(git(copy, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(copy, 'status', '--porcelain')).toBe('');
    } finally {
      removeGitFixture(copy);
    }
  });

  it('isolates a copy: a commit in one is seen by neither the template nor a sibling', () => {
    const a = copyGitTemplate(template, 'git-fixture-copy-');
    const b = copyGitTemplate(template, 'git-fixture-copy-');
    try {
      writeFileSync(join(a, 'a.txt'), 'two\n');
      git(a, 'commit', '-q', '-am', 'c2');

      expect(git(a, 'rev-parse', 'HEAD')).not.toBe(head);
      expect(git(b, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(template, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(template, 'status', '--porcelain')).toBe('');
    } finally {
      removeGitFixture(a);
      removeGitFixture(b);
    }
  });
});

describe('buildGitTemplate', () => {
  it('removes its directory and rethrows when the build fails', () => {
    let seen = '';
    expect(() =>
      buildGitTemplate('git-fixture-broken-', (dir) => {
        seen = dir;
        throw new Error('build broke');
      }),
    ).toThrow('build broke');
    expect(seen).not.toBe('');
    expect(existsSync(seen)).toBe(false);
  });
});

/**
 * #1852 / #1802: every fixture `git commit` otherwise ends in a detached
 * `git maintenance run --auto`. It outlives the commit, so it can still be
 * writing in the template while `copyGitTemplate` reads it, or in a copy while
 * `removeGitFixture` deletes it. Trace2 records every git that starts,
 * detached children included.
 */
describe('quiet fixture git (#1852, #1802)', () => {
  /** The `cmd_name` hierarchies trace2 saw while one commit ran. */
  function commitHierarchies(globalConfig: string): string[] {
    const root = mkdtempSync(join(tmpdir(), 'git-fixture-quiet-'));
    try {
      const repo = join(root, 'repo');
      const trace = join(root, 'trace');
      mkdirSync(repo);
      mkdirSync(trace);
      const env = {
        ...process.env,
        GIT_CONFIG_GLOBAL: globalConfig,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_TRACE2_EVENT: trace,
      };
      const run = (...args: string[]) =>
        execFileSync(
          'git',
          ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...args],
          { cwd: repo, env, encoding: 'utf-8' },
        );
      run('init', '-q', '-b', 'main');
      writeFileSync(join(repo, 'a.txt'), 'one\n');
      run('add', '-A');
      run('commit', '-q', '-m', 'c1');
      return readdirSync(trace)
        .flatMap((f) => readFileSync(join(trace, f), 'utf8').trim().split('\n'))
        .map(
          (line) => JSON.parse(line) as { event: string; hierarchy?: string },
        )
        .filter((e) => e.event === 'cmd_name')
        .map((e) => e.hierarchy ?? '');
    } finally {
      removeGitFixture(root);
    }
  }
  const background = (hs: string[]) =>
    hs.filter((h) => /(^|\/)(maintenance|gc)$/.test(h));

  it('a commit under an empty global config starts background maintenance (the positive the next test needs)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'git-fixture-empty-'));
    try {
      const empty = join(dir, 'empty.gitconfig');
      writeFileSync(empty, '');
      const hs = commitHierarchies(empty);
      expect(hs).toContain('commit');
      expect(background(hs)).not.toEqual([]);
    } finally {
      removeGitFixture(dir);
    }
  });

  it('writeQuietGitConfig leaves a commit with nothing running behind it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'git-fixture-cfg-'));
    try {
      const quiet = writeQuietGitConfig(join(dir, '.gitconfig'));
      expect(quiet).toBe(join(dir, '.gitconfig'));
      const hs = commitHierarchies(quiet);
      expect(hs).toContain('commit');
      expect(background(hs)).toEqual([]);
    } finally {
      removeGitFixture(dir);
    }
  });
});

describe('useQuietFixtureGit', () => {
  const before = process.env.GIT_CONFIG_GLOBAL;
  useQuietFixtureGit();

  it('points GIT_CONFIG_GLOBAL at the quiet config for the whole file', () => {
    const path = process.env.GIT_CONFIG_GLOBAL;
    expect(path).toBeDefined();
    expect(path).not.toBe(before);
    expect(readFileSync(path!, 'utf8')).toBe(QUIET_GIT_CONFIG);
  });
});
