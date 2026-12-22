// hardening/paths -- containment and symlink checks for skill reads (ADR 0051,
// #1906).
//
// A skill reads files a hostile branch can plant. A symlink can point a read
// at a secret outside the repository, or a write at a file the operator never
// meant to touch, and a symlinked PARENT reaches the same place a symlinked
// file does. So the default is strict: `symlinkOnPath` `lstat`s every segment
// from the root down (never `stat`, which follows a link), and a reader refuses
// any link it finds. `realWithin` then confirms, or for a reader that opts in
// to following links decides, that the realpath stays inside the realpath'd
// root.
//
// Every containment test uses `within`, the one predicate ADR 0051 names, so
// a child called `..foo` is inside and `..` is not, in every skill alike.

import fs from 'node:fs';
import path from 'node:path';

/**
 * Whether `p` is `base` or inside it. Both should already be absolute and
 * spelled the same way (both resolved, or both realpaths).
 *
 * @param {string} base
 * @param {string} p
 * @returns {boolean}
 */
export function within(base, p) {
  const rel = path.relative(base, p);
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

/**
 * Whether a segment of `rel` below `root` is a symlink. Null when a segment
 * is missing: nothing below it can be a link yet.
 *
 * @param {string} root
 * @param {string} rel
 * @returns {boolean | null}
 */
export function symlinkOnPath(root, rel) {
  let cur = root;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (!st) return null;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

/**
 * Whether `p`, links followed, lands inside `root`, links followed. Both must
 * exist; a missing path throws its errno, as `fs.realpathSync` does.
 *
 * @param {string} root
 * @param {string} p
 * @returns {boolean}
 */
export function realWithin(root, p) {
  return within(fs.realpathSync(root), fs.realpathSync(p));
}
