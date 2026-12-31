/**
 * Where the coverage config and its templates are read from: the files on
 * disk, or a commit. `canary verify` reads both, so a PR can't lower its own
 * bar by editing the config it is judged by.
 */
import { readdirSync } from 'node:fs';
import { posix, resolve } from 'node:path';

import { readTextOrNull } from '../../core/fs-glob.js';
import { nulList, readGit } from '../../core/safe-git.js';

export interface ConfigSource {
  /** A file's text, or null when it can't be read. */
  read(path: string): string | null;
  /** The names in `dir`, sorted: its folders, or its `.json` files. */
  entries(dir: string, kind: 'folders' | 'json'): string[];
}

/** Relative paths resolve against `root`; absolute ones are used as they are. */
export function diskSource(root: string): ConfigSource {
  return {
    read: (path) => readTextOrNull(resolve(root, path)),
    entries: (dir, kind) => {
      try {
        return readdirSync(resolve(root, dir), { withFileTypes: true })
          .filter((e) =>
            kind === 'folders'
              ? e.isDirectory()
              : e.isFile() && e.name.endsWith('.json'),
          )
          .map((e) => e.name)
          .sort();
      } catch {
        return [];
      }
    },
  };
}

/** `ls-tree` modes: a folder, and a plain or executable file (not a link). */
const FOLDER = /^040000 /;
const FILE = /^100\d{3} /;

/**
 * The same files as `commit` holds them. `top` is the top of the checkout and
 * `inside` the config's root from there ('' for the top itself). A link reads
 * as the path it holds, which no config parser accepts.
 */
export function commitSource(
  top: string,
  inside: string,
  commit: string,
): ConfigSource {
  const at = (path: string): string | null => {
    const full = posix.join(inside, path);
    return posix.isAbsolute(path) || full.startsWith('../') ? null : full;
  };
  return {
    read: (path) => {
      const full = at(path);
      return full === null
        ? null
        : readGit(top, ['cat-file', 'blob', `${commit}:${full}`]);
    },
    entries: (dir, kind) => {
      const full = at(dir);
      if (full === null) return [];
      const args = ['ls-tree', '-z', commit, '--', `${full}/`];
      const wanted = kind === 'folders' ? FOLDER : FILE;
      return nulList(readGit(top, args) ?? '')
        .filter((row) => wanted.test(row))
        .map((row) => posix.basename(row.slice(row.indexOf('\t') + 1)))
        .filter((name) => kind === 'folders' || name.endsWith('.json'))
        .sort();
    },
  };
}
