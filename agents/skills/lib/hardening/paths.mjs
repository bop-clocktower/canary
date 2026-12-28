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

/** Symlink hops one walk may take before it is a loop (Linux MAXSYMLINKS). */
const MAX_HOPS = 40;

/** `p` split into its root (empty when relative) and its segments. */
function splitPath(p) {
  const top = path.isAbsolute(p) ? path.parse(p).root : '';
  return { top, segs: p.slice(top.length).split(/[\\/]+/) };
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
 * A link is expanded ONE HOP at a time (`readlink`, its target's segments put
 * back at the front of the queue, from the filesystem root when the target is
 * absolute), never by `realpath`, which would skip a link in the middle of a
 * chain: outside-alias -> repo/.canary -> outside has to be caught at
 * repo/.canary. More than 40 hops throws ELOOP, as the kernel does. The walk
 * stops at the first link inside `root`; `path` is then that link.
 *
 * @param {string} root
 * @param {string} file
 * @returns {{path: string, link: string | null}}
 */
export function physicalWithin(root, file) {
  const realRoot = fs.realpathSync(root);
  const start = splitPath(file);
  let cur = fs.realpathSync(start.top || process.cwd());
  const queue = [...start.segs];
  let hops = 0;
  while (queue.length) {
    const seg = queue.shift();
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, seg);
    if (!lstatOrNull(next)?.isSymbolicLink()) cur = next;
    else if (within(realRoot, next)) return { path: next, link: next };
    else cur = followOneHop(next, cur, queue, ++hops, file);
  }
  return { path: cur, link: null };
}

/**
 * Expand the link at `link` (whose parent is `cur`) by one hop: its target's
 * segments go back on the front of `queue`. Returns where the walk resumes:
 * the filesystem root for an absolute target, else `cur`.
 */
function followOneHop(link, cur, queue, hops, file) {
  if (hops > MAX_HOPS)
    throw Object.assign(
      new Error(`ELOOP: more than ${MAX_HOPS} symlinks resolving ${file}`),
      { code: 'ELOOP' },
    );
  const target = splitPath(fs.readlinkSync(link));
  queue.unshift(...target.segs);
  return target.top || cur;
}

/**
 * The physical path of `file`, for a file that belongs to the tree at `root`.
 * Throws when the path reaches a symlink that sits inside `root` (CWE-59): the
 * checked-out branch decides what is a link there, so a committed directory
 * link, a dangling file link, or a `link/..` in the path would point a write at
 * a file nobody named. Read and write the returned path, so the path that was
 * checked is the path that is used. A `root` that does not exist holds no
 * link, and `file` comes back as given for its own read or write to fail.
 *
 * @param {string} root
 * @param {string} file
 * @returns {string}
 */
export function noLinkWithin(root, file) {
  if (!fs.existsSync(root)) return file;
  const { path: physical, link } = physicalWithin(root, file);
  if (link)
    throw new Error(
      `${file} is or passes through a symlink inside the repository (${link}); refusing to read or write it`,
    );
  return physical;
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
