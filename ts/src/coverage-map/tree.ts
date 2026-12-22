/**
 * The file list discovery reads (wildcat D6): every file in the checkout,
 * honouring `.gitignore`, never a workspace config. Workspace-scoped
 * discovery is how an MFE outside the workspace stayed invisible.
 *
 * git lists the tree: tracked files (`--cached`) as they are, and untracked
 * ones (`--others --exclude-standard`) minus dependency and build-output
 * directories. A tracked `packages/build/package.json` is the repo's own
 * code, so the skip list never drops it. Outside a checkout the walk falls
 * back to the filesystem and says so, because a listing that silently
 * ignored nothing would read as complete.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { WORKSPACE_SKIP_DIRS } from '../core/fs-glob.js';

export interface TreeListing {
  /** Repo-relative paths with `/` separators, sorted. */
  files: string[];
  /** False when git could not list the tree, so `.gitignore` was not applied. */
  gitignore: boolean;
}

export type GitRunner = (
  args: string[],
  cwd: string,
) => { status: number | null; stdout: string };

/**
 * Dependencies, build output and vendored code. Applied only to files git
 * does not track (and to the non-git walk), where they are usually output.
 */
const SKIP_DIRS: ReadonlySet<string> = new Set([
  ...WORKSPACE_SKIP_DIRS,
  'vendor',
  'third_party',
  'out',
]);

/**
 * git with every `GIT_*` variable dropped: inside a hook, `GIT_DIR` points
 * at the hook's repository and would list its files instead of `cwd`'s.
 */
export const gitRunner: GitRunner = (args, cwd) => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  const res = spawnSync('git', args, {
    cwd,
    env,
    encoding: 'utf-8',
    maxBuffer: Infinity,
  });
  return { status: res.error ? null : res.status, stdout: res.stdout ?? '' };
};

export function listTreeFiles(
  root: string,
  run: GitRunner = gitRunner,
): TreeListing {
  const tracked = run(['ls-files', '-z', '--cached'], root);
  const untracked = run(
    ['ls-files', '-z', '--others', '--exclude-standard'],
    root,
  );
  if (tracked.status !== 0 || untracked.status !== 0)
    return { files: walk(root, '').sort(), gitignore: false };
  const present = (f: string): boolean => f !== '' && existsSync(join(root, f));
  const files = new Set([
    ...tracked.stdout.split('\0').filter(present),
    ...untracked.stdout
      .split('\0')
      .filter((f) => present(f) && !inSkippedDir(f)),
  ]);
  return { files: [...files].sort(), gitignore: true };
}

function inSkippedDir(rel: string): boolean {
  return rel
    .split('/')
    .slice(0, -1)
    .some((seg) => SKIP_DIRS.has(seg));
}

function walk(root: string, rel: string): string[] {
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const child = rel === '' ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory() && !SKIP_DIRS.has(e.name))
      out.push(...walk(root, child));
    else if (e.isFile()) out.push(child);
  }
  return out;
}
