// globs -- the path globs a `featureMap` uses.
//
// A copy of npm/src/reporters/ingest/entry/globs.ts: a shipped skill cannot
// import that package's TypeScript, and a map must mean the same thing in the
// reporter and in canary-site.config.json. canary-starling-config.test.ts
// fails if the two differ.

/** `**` crosses directories, `*` and `?` stay within one path segment. */
const GLOB_TOKENS = {
  '**/': '(?:.*/)?',
  '**': '.*',
  '*': '[^/]*',
  '?': '[^/]',
};

/** `{a,b}` and `[ab]` are not glob syntax here; they would match literally. */
export const isUnsupportedGlob = (glob) => /[{}[\]]/.test(glob);

export function globToRegExp(glob) {
  const re = glob.replace(
    /\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g,
    (t) => GLOB_TOKENS[t] ?? `\\${t}`,
  );
  return new RegExp(`^${re}$`);
}
