// canary-katana's diff base must not assume a `main` mainline.
//
// A consumer whose feature branches land on an integration branch (e.g.
// develop -> uat -> main) had katana diff against `origin/main`, so every
// deletion merged to develop but not yet to main reappeared on each branch's
// diff. The only fix available to it was editing its vendored copy, which the
// drift check flags and the next re-sync reverts. These tests pin the order
// resolveBase now walks: explicit ref, BASE_REF, GITHUB_BASE_REF, origin/HEAD,
// the built-in candidates, HEAD's parent.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import * as diffscan from '../claude-code/canary-katana/scripts/diffscan.mjs';
import { main } from '../claude-code/canary-katana/scripts/cli.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const git = (repo: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const commit = (repo: string, file: string, body: string, msg: string) => {
  fs.writeFileSync(path.join(repo, file), body);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', msg);
  return git(repo, 'rev-parse', 'HEAD');
};

/**
 * main(A) <- develop(B) <- feat/x(C), with origin/main and origin/develop as
 * remote-tracking refs and no origin/HEAD. merge-base with main is A, with
 * develop is B, so each test can tell which mainline was chosen.
 */
function integrationRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-base-'));
  tmps.push(dir);
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  git(repo, 'config', 'user.email', 'ada@example.com');
  git(repo, 'config', 'user.name', 'Ada Lovelace');
  const a = commit(repo, 'a.txt', 'a\n', 'chore: a');
  git(repo, 'checkout', '-b', 'develop');
  const b = commit(repo, 'b.txt', 'b\n', 'chore: b');
  git(repo, 'checkout', '-b', 'feat/x');
  const c = commit(repo, 'c.txt', 'c\n', 'chore: c');
  git(repo, 'update-ref', 'refs/remotes/origin/main', a);
  git(repo, 'update-ref', 'refs/remotes/origin/develop', b);
  return { repo, a, b, c };
}

describe('resolveBase order', () => {
  it('keeps the built-in order with no env and no origin/HEAD', () => {
    const { repo, a } = integrationRepo();
    expect(diffscan.resolveBase(repo, null, {})).toBe(a);
  });

  it('returns an explicit ref verbatim, ahead of BASE_REF', () => {
    const { repo } = integrationRepo();
    expect(diffscan.resolveBase(repo, 'main', { BASE_REF: 'develop' })).toBe(
      'main',
    );
  });

  it('BASE_REF as a bare local branch name', () => {
    const { repo, b } = integrationRepo();
    expect(diffscan.resolveBase(repo, null, { BASE_REF: 'develop' })).toBe(b);
  });

  it('BASE_REF as a bare name with no local branch falls to origin/<name>', () => {
    const { repo, b } = integrationRepo();
    git(repo, 'branch', '-D', 'develop');
    expect(diffscan.resolveBase(repo, null, { BASE_REF: 'develop' })).toBe(b);
  });

  it('BASE_REF as a slashed branch name also tries origin/<name>', () => {
    const { repo, b } = integrationRepo();
    git(repo, 'update-ref', 'refs/remotes/origin/release/9', b);
    expect(diffscan.resolveBase(repo, null, { BASE_REF: 'release/9' })).toBe(b);
  });

  it('BASE_REF as a remote-qualified ref', () => {
    const { repo, b } = integrationRepo();
    expect(
      diffscan.resolveBase(repo, null, { BASE_REF: 'origin/develop' }),
    ).toBe(b);
  });

  it('BASE_REF wins over GITHUB_BASE_REF and origin/HEAD', () => {
    const { repo, a } = integrationRepo();
    git(
      repo,
      'symbolic-ref',
      'refs/remotes/origin/HEAD',
      'refs/remotes/origin/develop',
    );
    expect(
      diffscan.resolveBase(repo, null, {
        BASE_REF: 'main',
        GITHUB_BASE_REF: 'develop',
      }),
    ).toBe(a);
  });

  it('an unresolvable BASE_REF is an error, never a silent fallback', () => {
    // A stated base katana cannot find is a finding: falling through to main
    // would scan a different range than the one the caller asked for.
    const { repo } = integrationRepo();
    expect(() =>
      diffscan.resolveBase(repo, null, { BASE_REF: 'no-such-branch' }),
    ).toThrow(/BASE_REF=no-such-branch/);
  });

  it('ignores a blank BASE_REF', () => {
    const { repo, a } = integrationRepo();
    expect(diffscan.resolveBase(repo, null, { BASE_REF: '  ' })).toBe(a);
  });

  it('GITHUB_BASE_REF resolves as origin/<base>', () => {
    const { repo, b } = integrationRepo();
    expect(
      diffscan.resolveBase(repo, null, { GITHUB_BASE_REF: 'develop' }),
    ).toBe(b);
  });

  it('an unfetched GITHUB_BASE_REF falls through to the next source', () => {
    // actions/checkout defaults to fetch-depth 1, so the base is often absent.
    const { repo, a } = integrationRepo();
    expect(
      diffscan.resolveBase(repo, null, { GITHUB_BASE_REF: 'release/9' }),
    ).toBe(a);
  });

  it("origin/HEAD (the remote's default branch) beats the built-in list", () => {
    const { repo, b } = integrationRepo();
    git(
      repo,
      'symbolic-ref',
      'refs/remotes/origin/HEAD',
      'refs/remotes/origin/develop',
    );
    expect(diffscan.resolveBase(repo, null, {})).toBe(b);
  });

  it("falls back to HEAD's parent when nothing else resolves", () => {
    const { repo, b } = integrationRepo();
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/develop');
    git(repo, 'branch', '-D', 'main', 'develop');
    expect(diffscan.resolveBase(repo, null, {})).toBe(b);
  });

  it('reads process.env when no env is passed', () => {
    const { repo, b } = integrationRepo();
    vi.stubEnv('BASE_REF', 'develop');
    expect(diffscan.resolveBase(repo, null)).toBe(b);
  });
});

describe('cli wiring', () => {
  it('reports an unresolvable BASE_REF and writes nothing', () => {
    const { repo } = integrationRepo();
    vi.stubEnv('BASE_REF', 'no-such-branch');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(main(['--repo', repo])).toBe(1);
    expect(err.mock.calls.flat().join('\n')).toMatch(/BASE_REF=no-such-branch/);
    expect(fs.existsSync(path.join(repo, '.canary', 'quarantine.json'))).toBe(
      false,
    );
  });
});
