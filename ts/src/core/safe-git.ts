/**
 * Read-only git for a checkout canary does not trust. Null when git can't
 * answer: not a repository, git missing, or the command failed.
 *
 * `GIT_*` is dropped so a hook's `GIT_DIR` cannot answer for another
 * repository, and `-C` leaves the child's cwd out of the scanned tree.
 */

import { spawnSync } from 'node:child_process';

// `core.fsmonitor` names a program git runs, and a bare repository committed as
// plain files brings its own config. A partial clone fetches a missing object
// over a transport its config names. `GIT_NO_LAZY_FETCH` stops that; older gits
// need the protocol block.
const OFFLINE = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };
const SAFE = ['core.fsmonitor=false', 'safe.bareRepository=explicit'];

/** `git -C <root> <args>`'s stdout, untrimmed, or null on any failure. */
export function readGit(root: string, args: string[]): string | null {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  const res = spawnSync(
    'git',
    [...SAFE.flatMap((setting) => ['-c', setting]), '-C', root, ...args],
    {
      env: { ...env, GIT_OPTIONAL_LOCKS: '0', ...OFFLINE },
      encoding: 'utf-8',
      maxBuffer: Infinity,
    },
  );
  return res.error || res.status !== 0 ? null : res.stdout;
}

/** The entries of `-z` output. */
export const nulList = (out: string): string[] =>
  out.split('\0').filter((p) => p !== '');
