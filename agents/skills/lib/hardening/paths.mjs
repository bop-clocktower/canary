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
import process from 'node:process';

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

/** `lstat`, or null when the path is missing or a parent is not a directory. */
function lstatOrNull(p) {
  try {
    return fs.lstatSync(p, { throwIfNoEntry: false }) ?? null;
  } catch (exc) {
    if (exc.code === 'ENOTDIR') return null;
    throw exc;
  }
}

/**
 * Walk `file` the way the OS will, one segment at a time and never folding a
 * `..` lexically, and return its physical path with the first symlink found
 * physically inside `root`. `path.resolve` folds `link/..` before looking, but
 * the OS follows `link` first, so a lexical check and the real write can land
 * in different places. Callers write to the returned `path`, so the path that
 * was checked is the path that is written. Links outside `root` (a symlinked
 * `/tmp`, a repo reached through an alias) are followed and do not count.
 *
 * @param {string} root
 * @param {string} file
 * @returns {{path: string, link: string | null}}
 */
export function physicalWithin(root, file) {
  const realRoot = fs.realpathSync(root);
  const top = path.isAbsolute(file) ? path.parse(file).root : '';
  let cur = fs.realpathSync(top || process.cwd());
  let link = null;
  const segs = file.slice(top.length).split(/[\\/]+/);
  for (const seg of segs.filter((s) => s && s !== '.')) {
    if (seg === '..') {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, seg);
    const st = lstatOrNull(next);
    if (st?.isSymbolicLink()) {
      if (!link && within(realRoot, next)) link = next;
      cur = fs.existsSync(next) ? fs.realpathSync(next) : next;
    } else cur = next;
  }
  return { path: cur, link };
}

/**
 * Write `data` to `file` without ever writing through a symlink at `file`.
 *
 * `writeFileSync` follows a link at its target: a dangling one creates the
 * file it names, anywhere, and a live one rewrites it. So a link at `file`
 * throws, naming the path so the caller can say why. The open itself carries
 * O_NOFOLLOW where the platform has it (every POSIX one), so a link planted
 * between that check and the open fails the open (ELOOP) instead of being
 * followed: no check-then-use window on the final component. The write is in
 * place, so the file keeps its mode and a read-only file still refuses it.
 * Windows has no O_NOFOLLOW; there the `lstat` check stands alone. The PARENT
 * is the caller's to check (`symlinkOnPath`) before it gets here.
 *
 * @param {string} file
 * @param {string} data
 */
export function writeFileNoFollow(file, data) {
  const refuse = () =>
    new Error(`refusing to write through a symlink: ${file}`);
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
    throw refuse();
  const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW = 0 } = fs.constants;
  let fd;
  try {
    fd = fs.openSync(file, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o666);
  } catch (exc) {
    throw exc.code === 'ELOOP' ? refuse() : exc;
  }
  try {
    fs.writeFileSync(fd, data, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}
