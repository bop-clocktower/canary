/**
 * Build a git fixture once per file, hand each test a cheap private copy
 * (#1243, #1245).
 *
 * Several contract suites need a real repository per test, and used to build
 * it in `beforeEach`: `git init`, a few commits, sometimes a bare origin plus a
 * clone and a push. Every one of those is a synchronous process spawn. On an
 * idle machine the whole hook costs ~150-300 ms; with several agents and
 * vitest workers sharing the cores (load average 4-14) the same hook ran past
 * vitest's 10 s `hookTimeout` and failed whichever tests it happened to land
 * on — a different set each run, never the code under test.
 *
 * The fix is to pay the spawn cost once. `buildGitTemplate` runs the caller's
 * build in `beforeAll`; `copyGitTemplate` gives every test its own copy with a
 * plain recursive file copy and spawns no process at all. A git repository is
 * just files, so the copy is a whole, independent repository: commits,
 * branches, pushes to a bare origin inside the copy, and worktrees all stay in
 * that copy. The isolation each test relied on is unchanged.
 *
 * One caveat callers must handle: anything git recorded as an ABSOLUTE path
 * still names the template (a clone's `remote.origin.url` is the usual one).
 * Re-point it after copying — branch-prune does with one `remote set-url`.
 *
 * Not named `*.test.ts`, so vitest's `test/*.test.ts` glob never collects it.
 * Its own tests live in `git-fixture-testkit.test.ts`.
 */

import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll } from 'vitest';

/**
 * A global git config that starts no background work (#1852, #1802; the
 * same fix #1795 made for #1772).
 *
 * Without it every fixture `git commit` ends in a detached
 * `git maintenance run --auto`, and a push runs one on the bare origin too.
 * That process outlives the git that started it, so it can still be writing
 * in a template while `copyGitTemplate` reads it, or in a copy while
 * `removeGitFixture` deletes it. It has to be GLOBAL config: git drops `-c`
 * and `GIT_CONFIG_COUNT` for a local origin's receive-pack.
 */
export const QUIET_GIT_CONFIG = [
  '[gc]',
  '\tauto = 0',
  '\tautoDetach = false',
  '[maintenance]',
  '\tauto = false',
  '[receive]',
  '\tautogc = false',
  '',
].join('\n');

/**
 * Write the quiet config to `path` and return it. Suites that run a step with
 * its own `HOME` write it as `$HOME/.gitconfig`, so a step's
 * `git config --global` still lands in that test's own file.
 */
export function writeQuietGitConfig(path: string): string {
  writeFileSync(path, QUIET_GIT_CONFIG);
  return path;
}

/**
 * Point `GIT_CONFIG_GLOBAL` at the quiet config for the calling test file,
 * and put the old value back afterwards. Call it at the top level of the
 * file, BEFORE the `beforeAll` that builds a template, so the build is quiet
 * too. Every git the file starts with an inherited environment, including the
 * CLI under test, picks it up.
 */
export function useQuietFixtureGit(): void {
  let dir: string | undefined;
  let previous: string | undefined;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'git-fixture-quiet-cfg-'));
    previous = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = writeQuietGitConfig(
      join(dir, 'global.gitconfig'),
    );
  });
  afterAll(() => {
    if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previous;
    if (dir) removeGitFixture(dir);
  });
}

/**
 * Timeout for the one `beforeAll` that calls `buildGitTemplate`.
 *
 * Deliberately generous. The build does the same spawns one old `beforeEach`
 * did, and that work alone was measured past 10 s under load — so the default
 * `hookTimeout` would still fail the file, just once instead of per test. The
 * hook is synchronous, so this does not bound a hang (vitest cannot interrupt
 * a blocked worker; see `vitest.config.ts`); it only stops a slow-but-finished
 * build from being reported as a failure.
 */
export const GIT_TEMPLATE_BUILD_TIMEOUT_MS = 60_000;

/**
 * Create a temp directory, run `build` in it, and return the directory. On a
 * throw the directory is removed and the error rethrown, so a broken build
 * never leaks a half-made repository into the temp dir.
 */
export function buildGitTemplate(
  prefix: string,
  build: (dir: string) => void,
): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    build(dir);
  } catch (err) {
    removeGitFixture(dir);
    throw err;
  }
  return dir;
}

/** A fresh temp directory holding a full copy of `template`. Spawns nothing. */
export function copyGitTemplate(template: string, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cpSync(template, dir, { recursive: true });
  return dir;
}

/** Remove a template or a copy (best-effort; git objects are read-only). */
export function removeGitFixture(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
