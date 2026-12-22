/**
 * The file list discovery reads (wildcat D6): every file in the checkout,
 * honouring `.gitignore`, never a workspace config. Workspace-scoped
 * discovery is how an MFE outside the workspace stayed invisible.
 *
 * git lists the tree: tracked files (`--cached`) and untracked ones
 * (`--others --exclude-standard`). Dependency directories (`node_modules`,
 * `vendor`, ...) are skipped either way: a committed `node_modules` (a JS
 * GitHub Action) is someone else's code, and each of its package.json files
 * would read as a deployable (N1). Build-output directories (`build`, `out`,
 * ...) are skipped only when untracked: a tracked `packages/build/` is the
 * repo's own code (I3). Tracked files skipped are counted by directory name
 * for the report. Outside a checkout the walk falls back to the filesystem
 * and says so, because a listing that silently ignored nothing would read
 * as complete.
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
  /** Tracked files left out because they sit in a dependency directory. */
  skippedTracked: SkippedTracked[];
}

/** Tracked files skipped under dependency directories named `dir`. */
export interface SkippedTracked {
  dir: string;
  files: number;
}

export type GitRunner = (
  args: string[],
  cwd: string,
) => { status: number | null; stdout: string };

/** Dependencies and vendored code: skipped whether git tracks them or not. */
const DEPENDENCY_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  'bower_components',
  'vendor',
  'third_party',
  '.venv',
  'venv',
  '.git',
  '__pycache__',
]);

/**
 * Every directory skipped when untracked (and in the non-git walk): the
 * dependency dirs plus build output (`build`, `dist`, `out`, `coverage`, ...).
 */
const SKIP_DIRS: ReadonlySet<string> = new Set([
  ...WORKSPACE_SKIP_DIRS,
  ...DEPENDENCY_DIRS,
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
    return {
      files: walk(root, '').sort(),
      gitignore: false,
      skippedTracked: [],
    };
  const present = (f: string): boolean => f !== '' && existsSync(join(root, f));
  const files = new Set<string>();
  const skipped = new Map<string, number>();
  for (const f of tracked.stdout.split('\0').filter(present)) {
    const dep = skippedBy(f, DEPENDENCY_DIRS);
    if (dep === null) files.add(f);
    else skipped.set(dep, (skipped.get(dep) ?? 0) + 1);
  }
  for (const f of untracked.stdout.split('\0'))
    if (present(f) && skippedBy(f, SKIP_DIRS) === null) files.add(f);
  return {
    files: [...files].sort(),
    gitignore: true,
    skippedTracked: [...skipped]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([dir, n]) => ({ dir, files: n })),
  };
}

/** The outermost directory of `rel` named in `dirs`, or null. */
function skippedBy(rel: string, dirs: ReadonlySet<string>): string | null {
  return (
    rel
      .split('/')
      .slice(0, -1)
      .find((seg) => dirs.has(seg)) ?? null
  );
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
