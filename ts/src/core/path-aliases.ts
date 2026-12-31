/**
 * Follows the path aliases in a `tsconfig.json` or `jsconfig.json`, so an
 * import like `@/cart` counts as first-party code (#2134, #1915).
 *
 * An alias counts only when it leads to a file outside `node_modules`. That
 * keeps a package from being read as the repo's own code, whatever `paths` says.
 */

import { readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';

/** The aliases one config gives, with every place it names made absolute. */
interface Aliases {
  /** `paths`: the pattern, then the places to look, in order. */
  paths: [string, string[]][];
  baseUrl: string | null;
}

type Json = Record<string, unknown>;

const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json'];
const EXTENSIONS =
  '.ts .tsx .mts .cts .d.ts .js .jsx .mjs .cjs .vue .svelte'.split(' ');

function exists(path: string, kind: 'isFile' | 'isDirectory'): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.[kind]() ?? false;
  } catch {
    // A name too long, or a folder we may not read: no module either way.
    return false;
  }
}

const isFile = (path: string): boolean => exists(path, 'isFile');

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).filter((s) => typeof s === 'string');

/** The strings come first in each pattern: `"@/*"` must not open a comment. */
const COMMENTS = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TRAILING_COMMAS = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;

/** A config, comments and trailing commas allowed. `{}` if it can't be read. */
function readConfig(path: string): Json {
  try {
    const text = readFileSync(path, 'utf-8').replace(/^\uFEFF/, '');
    const json = text
      .replace(COMMENTS, (_, string?: string) => string ?? ' ')
      .replace(TRAILING_COMMAS, (_, string?: string) => string ?? '');
    const value: unknown = JSON.parse(json);
    return isObject(value) ? value : {};
  } catch {
    // The compiler reports a broken config. Here it only means no aliases.
    return {};
  }
}

/**
 * The configs one extends, as files. A parent that is a package holds shared
 * settings, not this repo's paths, so it is left out.
 */
function parentsOf(config: Json, dir: string): string[] {
  return strings(config['extends'])
    .filter((parent) => parent.startsWith('.') || isAbsolute(parent))
    .map((parent) => resolve(dir, parent))
    .map((file) => (isFile(file) ? file : `${file}.json`));
}

/** The options of a config, each parent's first. `leaf` is `${configDir}`. */
function optionsOf(path: string, leaf: string, seen: string[] = []): Aliases {
  const found: Aliases = { paths: [], baseUrl: null };
  if (seen.includes(path) || !isFile(path)) return found;
  const config = readConfig(path);
  const dir = dirname(path);
  for (const parent of parentsOf(config, dir)) {
    const next = optionsOf(parent, leaf, [...seen, path]);
    if (next.paths.length > 0) found.paths = next.paths;
    found.baseUrl = next.baseUrl ?? found.baseUrl;
  }
  const options = config['compilerOptions'];
  return isObject(options) ? withOwn(options, found, dir, leaf) : found;
}

/** `inherited`, with what a config's own options replace. */
function withOwn(
  options: Json,
  inherited: Aliases,
  dir: string,
  leaf: string,
): Aliases {
  const from = (base: string, place: string) =>
    resolve(base, place.replace('${configDir}', leaf));
  const [own] = strings(options['baseUrl']);
  const baseUrl = own === undefined ? inherited.baseUrl : from(dir, own);
  if (!isObject(options['paths'])) return { ...inherited, baseUrl };
  const paths = Object.entries(options['paths'])
    .filter(([, places]) => Array.isArray(places))
    .map(([key, places]): [string, string[]] => [
      key,
      strings(places).map((place) => from(baseUrl ?? dir, place)),
    ]);
  return { paths, baseUrl };
}

/** A config's own aliases, else those of the configs it is split into. */
function aliasesIn(path: string): Aliases[] {
  const { references } = readConfig(path);
  const parts = (Array.isArray(references) ? references : [])
    .flatMap((r) => (isObject(r) ? strings(r['path']) : []))
    .map((part) => resolve(dirname(path), part))
    .map((p) => (exists(p, 'isDirectory') ? join(p, CONFIG_NAMES[0]!) : p));
  return [path, ...parts]
    .map((p) => optionsOf(p, dirname(p)))
    .filter((a) => a.paths.length > 0 || a.baseUrl !== null);
}

/** The nearest config above `file`, inside its repo, that has aliases. */
function aliasesFor(file: string): Aliases[] {
  let dir = dirname(resolve(file));
  for (;;) {
    for (const name of CONFIG_NAMES) {
      const path = join(dir, name);
      const found = isFile(path) ? aliasesIn(path) : [];
      if (found.length > 0) return found;
    }
    const up = dirname(dir);
    if (up === dir || statSync(join(dir, '.git'), { throwIfNoEntry: false }))
      return [];
    dir = up;
  }
}

/** Is there a module at `path`, spelled as an import may spell it? */
function isModule(path: string): boolean {
  if (path.split(sep).includes('node_modules')) return false;
  // `./add.js` is how TypeScript names `add.ts`.
  const bare = path.replace(/\.([cm]?)jsx?$/, '');
  return (
    isFile(path) ||
    EXTENSIONS.some(
      (ext) =>
        isFile(path + ext) ||
        isFile(join(path, `index${ext}`)) ||
        (bare !== path && isFile(bare + ext)),
    )
  );
}

/** The text a pattern's one `*` stands for in a specifier, or `null`. */
function starOf(specifier: string, key: string): string | null {
  const [prefix = '', suffix, more] = key.split('*');
  if (suffix === undefined || more !== undefined) return null;
  const end = specifier.length - suffix.length;
  const matches = specifier.startsWith(prefix) && specifier.endsWith(suffix);
  return matches && end >= prefix.length
    ? specifier.slice(prefix.length, end)
    : null;
}

/** Where `paths` sends a specifier. The longest prefix wins, as in the compiler. */
function mapped(specifier: string, paths: Aliases['paths']): string[] {
  const exact = paths.find(([key]) => key === specifier);
  if (exact) return exact[1];
  let longest = -1;
  let found: string[] = [];
  for (const [key, places] of paths) {
    const star = starOf(specifier, key);
    if (star === null || key.indexOf('*') <= longest) continue;
    longest = key.indexOf('*');
    found = places.map((place) => place.replaceAll('*', () => star));
  }
  return found;
}

/**
 * A lookup for the imports of `file`: the absolute path a specifier stands for,
 * spelled the way a relative import would spell it, or `null` when it is no
 * alias. The config is read once, and only if an import needs it.
 */
export function aliasResolver(
  file: string,
): (specifier: string) => string | null {
  let configs: Aliases[] | null = null;
  return (specifier) => {
    if (/^(?:[./]|$)/.test(specifier) || isBuiltin(specifier)) return null;
    for (const { paths, baseUrl } of (configs ??= aliasesFor(file))) {
      const places = [...mapped(specifier, paths)];
      if (baseUrl !== null) places.push(join(baseUrl, specifier));
      const hit = places.find(isModule);
      if (hit !== undefined) return hit;
    }
    return null;
  };
}

/** An import's opening quote. The text after it is blank in `code`. */
const IMPORTS =
  /(?<![\w$.])(?:from\s*|import\s*\(\s*|require\s*\(\s*)(['"`])[^'"`]*\1/g;

/**
 * `source` with the first character of every aliased specifier turned into a
 * dot: `@/cart` becomes `./cart`. A caller that knows first-party code by its
 * leading dot then reads both the same, and no offset moves.
 *
 * `code` is `source` with its strings blanked, so an import that is only quoted
 * in a string is left alone.
 */
export function dotAliases(source: string, code: string, file: string): string {
  const resolveAlias = aliasResolver(file);
  let out = source;
  for (const m of code.matchAll(IMPORTS)) {
    const end = m.index + m[0].length - 1;
    const start = m.index + m[0].indexOf(m[1]!) + 1;
    if (resolveAlias(source.slice(start, end)) === null) continue;
    out = `${out.slice(0, start)}.${out.slice(start + 1)}`;
  }
  return out;
}
