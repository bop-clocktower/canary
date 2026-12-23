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
  openSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

/** A write was refused because a path component is a symlink. */
export class SymlinkRefusedError extends Error {
  constructor(readonly link: string) {
    super(`refusing to write through a symlink: ${link}`);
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
