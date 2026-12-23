/**
 * The paths under a directory that git ignores (#1362).
 *
 * The scanners walked whatever was on disk, so agent worktrees kept in a
 * gitignored directory were each read as another copy of the whole suite: a
 * desk scan reported ~27x the files CI saw. The skills hold a port of this in
 * `agents/skills/lib/source-walk.mjs`.
 */

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * Ignored files and directories under `root`, as `join(root, ...)` paths. A
 * wholly ignored directory is one entry, so its contents are never listed. A
 * tracked file is not ignored, whatever pattern it matches.
 *
 * Empty when git cannot answer (not a repository, git missing): no ignore
 * rules apply there. Empty too when `root` is itself ignored, because the
 * caller named it, and filtering would silently scan nothing.
 *
 * `GIT_*` is dropped so a hook's `GIT_DIR` cannot answer for another
 * repository, and `-C` leaves the child's cwd out of the scanned tree.
 */
export function ignoredPaths(root: string): ReadonlySet<string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  // The scanned repository is untrusted: `core.fsmonitor` names a program git
  // runs, and a bare repository committed as plain files brings its own config.
  // A partial clone fetches a missing `.gitignore` over a transport its config
  // names. `GIT_NO_LAZY_FETCH` stops that; older gits need the protocol block.
  const offline = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };
  const safe = ['core.fsmonitor=false', 'safe.bareRepository=explicit'];
  const args = ['ls-files', '-z', '--others', '--ignored'];
  const res = spawnSync(
    'git',
    [
      ...safe.flatMap((setting) => ['-c', setting]),
      ...['-C', root, ...args, '--exclude-standard', '--directory'],
    ],
    {
      env: { ...env, GIT_OPTIONAL_LOCKS: '0', ...offline },
      encoding: 'utf-8',
      maxBuffer: Infinity,
    },
  );
  if (res.error || res.status !== 0) return new Set();
  const listed = res.stdout.split('\0').filter((p) => p !== '');
  if (listed.includes('./')) return new Set();
  return new Set(listed.map((p) => join(root, p.replace(/\/$/, ''))));
}
