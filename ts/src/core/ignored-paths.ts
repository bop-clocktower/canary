/**
 * The paths under a directory that git ignores (#1362).
 *
 * The scanners walked whatever was on disk, so agent worktrees kept in a
 * gitignored directory were each read as another copy of the whole suite: a
 * desk scan reported ~27x the files CI saw. The skills hold a port of this in
 * `agents/skills/lib/source-walk.mjs`.
 */

import { join } from 'node:path';

import { nulList, readGit } from './safe-git.js';

/**
 * Ignored files and directories under `root`, as `join(root, ...)` paths. A
 * wholly ignored directory is one entry, so its contents are never listed. A
 * tracked file is not ignored, whatever pattern it matches.
 *
 * Empty when git cannot answer (not a repository, git missing): no ignore
 * rules apply there. Empty too when `root` is itself ignored, because the
 * caller named it, and filtering would silently scan nothing.
 */
export function ignoredPaths(root: string): ReadonlySet<string> {
  const args = ['ls-files', '-z', '--others', '--ignored'];
  const out = readGit(root, [...args, '--exclude-standard', '--directory']);
  if (out === null) return new Set();
  const listed = nulList(out);
  if (listed.includes('./')) return new Set();
  return new Set(listed.map((p) => join(root, p.replace(/\/$/, ''))));
}
