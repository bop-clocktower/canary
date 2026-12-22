/**
 * Repo-relative globs for journey `paths`, template `match.paths` and marker
 * files: `**` spans directories, `*` and `?` stay within one segment.
 *
 * Not `core/fs-glob.ts`. That one walks the filesystem segment by segment
 * for the migrator and escapes `?` (its patterns are fixed in code). This
 * one tests whole repo-relative strings already listed by git, so it
 * compiles one RegExp per glob, and treats `?` as a one-character wildcard
 * because the globs are written by users in the manifest. Everything else
 * outside the dialect is rejected by `globError`, never read as a literal.
 */

/**
 * Why `glob` falls outside the dialect, or null when it is supported.
 * Anything else would compile to literal text and silently match nothing,
 * so a manifest glob ending `*.{ts,tsx}` must fail at load instead.
 */
export function globError(glob: string): string | null {
  if (/[{}]/.test(glob)) return 'brace expansion {a,b} is not supported';
  if (/[[\]]/.test(glob)) return 'bracket classes [...] are not supported';
  if (glob.includes('\\'))
    return 'backslashes are not supported; use / separators';
  if (glob.startsWith('./') || glob.startsWith('/'))
    return 'leading ./ or / is not supported; globs are repo-relative';
  if (glob.endsWith('/'))
    return `a trailing / matches no path; drop it, or use "${asDirGlob(glob)}" for everything under it`;
  return null;
}

/** `dir`, `dir/` or `dir/**` as `dir/**`. */
function asDirGlob(glob: string): string {
  const dir = glob.replace(/\/+$/, '');
  return dir.endsWith('**') ? dir : `${dir}/**`;
}

/**
 * `globError` for globs matched against file paths (journey `paths`). A last
 * segment with no wildcard and no `.` (`apps/web/e2e`) names a directory,
 * which no file path equals, so it would silently match nothing (N6). It is
 * rejected, not widened to `dir/**`, like every other glob outside the
 * dialect (I6). Ignore rules and template `match.paths` match directory ids,
 * where a literal directory is right, so they use `globError`.
 */
export function pathGlobError(glob: string): string | null {
  const why = globError(glob);
  if (why !== null) return why;
  const last = glob.slice(glob.lastIndexOf('/') + 1);
  if (!/[*?.]/.test(last))
    return `"${last}" looks like a directory, which matches no file; use "${asDirGlob(glob)}" for every file under it`;
  return null;
}

/**
 * Compiled globs by source. Attribution tests every journey's paths against
 * every test file, so the same few globs are matched thousands of times.
 * The RegExps carry no `g` flag, so sharing one is stateless.
 */
const compiled = new Map<string, RegExp>();

/** Compile `glob` to an anchored RegExp (memoised). */
export function globToRegExp(glob: string): RegExp {
  let re = compiled.get(glob);
  if (re === undefined) {
    re = compile(glob);
    compiled.set(glob, re);
  }
  return re;
}

function compile(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      re += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** True when `path` matches at least one glob. */
export function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((g) => globToRegExp(g).test(path));
}
