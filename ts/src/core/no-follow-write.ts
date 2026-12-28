/**
 * Writes that never follow a symlink (CWE-59: link following).
 *
 * The write surfaces that create files under a caller-named directory
 * (`write_test_file`, `init_suite` / the scaffolder, the `migrate --apply`
 * workflow install) used `existsSync` + `writeFileSync`. Both FOLLOW links:
 * a dangling link reads as "absent", and the write then creates the link's
 * target, wherever it points. These helpers inspect the link itself (`lstat`)
 * and open the final component with `O_NOFOLLOW`, so a planted link is refused
 * by name instead of written through.
 *
 * Only components BELOW the caller's root are inspected: the root and its
 * ancestors are the caller's own choice (macOS `/var -> /private/var` is a
 * symlink every temp dir sits under).
 */

import {
  closeSync,
  constants,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';

/** A write was refused because a path component is a symlink. */
export class SymlinkRefusedError extends Error {
  constructor(
    readonly link: string,
    message = `refusing to write through a symlink: ${link}`,
  ) {
    super(message);
    this.name = 'SymlinkRefusedError';
  }
}

/** True when `path` itself is a symlink, live or dangling. Never follows it. */
export function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Throw {@link SymlinkRefusedError} naming the first component of `rel` (a
 * root-relative path) that is a symlink. Components that do not exist yet are
 * fine -- the caller creates them as real directories and files.
 */
export function refuseSymlinkBelow(root: string, rel: string): void {
  let current = root;
  for (const part of rel.split(/[\\/]+/)) {
    if (part === '' || part === '.') continue;
    current = join(current, part);
    if (isSymlink(current)) throw new SymlinkRefusedError(current);
  }
}

/** `path` is `base` itself or lies under it. */
function isWithin(base: string, path: string): boolean {
  return path === base || path.startsWith(base + sep);
}

/**
 * A link stays inside `base` when its target is relative, lands under `base`
 * lexically, AND resolves under `base` for real. A link that does not resolve
 * is refused: the lexical answer alone is a validator differential, because
 * the OS follows an intermediate link before applying `..` (`a/up -> ..` plus
 * `leak -> a/up/../../x` normalises to `<base>/x` but lands above `base`).
 */
function linkStaysInside(base: string, link: string): boolean {
  const target = readlinkSync(link);
  if (isAbsolute(target)) return false;
  if (!isWithin(base, resolve(dirname(link), target))) return false;
  try {
    return isWithin(base, realpathSync(link));
  } catch {
    return false; // dangling: where it would land cannot be proven
  }
}

function walkForEscapingLinks(base: string, dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      if (!linkStaysInside(base, path)) {
        throw new SymlinkRefusedError(
          path,
          `refusing to copy a symlink that leads outside its tree: ${path}`,
        );
      }
    } else if (entry.isDirectory()) {
      walkForEscapingLinks(base, path);
    }
  }
}

/**
 * Throw naming the first symlink in the tree at `realDir` (already a realpath)
 * whose target is absolute or leads outside the tree. `cpSync` recreates a
 * link rather than copying its bytes, so such a link in a copied tree would
 * hand the copy a path into whatever the source machine had out there.
 */
export function refuseEscapingLinks(realDir: string): void {
  walkForEscapingLinks(realDir, realDir);
}

// Windows has no O_NOFOLLOW; there the lstat check above the open stands alone.
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;

/**
 * Write `data` to `path` without following a symlink at `path`.
 *
 * `exclusive` creates only (`O_EXCL`: an existing path, link or not, is
 * EEXIST); otherwise an existing regular file is truncated and overwritten.
 * The lstat gives the clear refusal; `O_NOFOLLOW` closes the window between
 * that check and the open (a link swapped in meanwhile fails with ELOOP).
 */
export function writeFileNoFollow(
  path: string,
  data: string | Uint8Array,
  exclusive = false,
): void {
  if (isSymlink(path)) throw new SymlinkRefusedError(path);
  const mode = exclusive ? constants.O_EXCL : constants.O_TRUNC;
  const flags = constants.O_WRONLY | constants.O_CREAT | mode | NO_FOLLOW;
  let fd: number;
  try {
    fd = openSync(path, flags, 0o666);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ELOOP') {
      throw new SymlinkRefusedError(path);
    }
    throw err;
  }
  try {
    writeFileSync(fd, data);
  } finally {
    closeSync(fd);
  }
}

/**
 * Write `<root>/<rel>`, creating its parent directories, and refuse when any
 * component below `root` is a symlink (#2106).
 */
export function writeBelowNoFollow(
  root: string,
  rel: string,
  data: string,
): void {
  refuseSymlinkBelow(root, rel);
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileNoFollow(path, data);
}
