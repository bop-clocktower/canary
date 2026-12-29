// imports -- which modules a test file imports, and whether one is an area.
//
// Read, not resolved: there is no tsconfig or bundler config here, so a bare or
// aliased specifier is matched by its trailing segments. A mock
// (`vi.mock`/`jest.mock`) is not an import: a test that mocks a module does not
// exercise it, even when it also imports it (#1333, `mocksOf`).

import { opaqueSpans } from './jsskips.mjs';
import { dirsOf, moduleKey, stripCodeSuffix } from './nearby.mjs';

// `from '...'`, `import '...'`, `import('...')`, `require('...')`.
const JS_IMPORT = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*(['"])([^'"\n]+)\1/g;
// `from pkg.mod import a, b` / `import *` / `import (a, b)`.
const PY_FROM =
  /^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+\(?([\w\s,*]+)/gm;
// `import a.b.c as x, d  # noqa` -- everything up to a comment.
const PY_IMPORT = /^[ \t]*import[ \t]+([^\n#]+)/gm;
const PY_DOTTED = /^[\w.]+$/;

// Alias roots (`@/x`, `~/x`, `#/x`) and npm scopes (`@acme/x`): neither names
// a directory in the repo, so both are dropped before matching.
const isAliasRoot = (seg) =>
  ['@', '~', '#'].includes(seg) || seg.startsWith('@');

// Source roots a package path skips: `@acme/core/engine` is
// packages/core/src/engine.ts.
const SOURCE_ROOTS = new Set(['src', 'lib']);
const withoutRoots = (segs) => segs.filter((s) => !SOURCE_ROOTS.has(s));

/** Resolve `parts` against `dirSegs`; null when it climbs out of the repo. */
function resolveSegs(dirSegs, parts) {
  const out = [...dirSegs];
  for (const part of parts) {
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else if (part !== '' && part !== '.') {
      out.push(part);
    }
  }
  return out;
}

/** One import record: an exact repo module `key`, or a tail of `segs`. */
function jsImport(rel, spec) {
  if (spec === '.' || spec === '..' || /^\.\.?\//.test(spec)) {
    const segs = resolveSegs(dirsOf(rel), spec.split('/'));
    return segs ? { key: moduleKey(segs.join('/')), segs: null } : null;
  }
  const segs = spec.split('/').filter(Boolean);
  if (!segs.length) return null;
  segs[segs.length - 1] = stripCodeSuffix(segs[segs.length - 1]);
  const alias = isAliasRoot(segs[0]);
  return { key: null, segs: alias ? segs.slice(1) : segs, alias };
}

/** A python module path; leading dots are relative to the test's package. */
function pyImport(rel, dotted) {
  const lead = /^\.*/.exec(dotted)[0].length;
  const segs = dotted.slice(lead).split('.').filter(Boolean);
  if (lead === 0) return { key: null, segs, alias: false };
  const dirs = dirsOf(rel);
  const base = dirs.slice(0, dirs.length - (lead - 1));
  return { key: [...base, ...segs].join('/'), segs: null };
}

/** `from pkg import a, b` imports pkg, pkg.a and pkg.b (a may be a module). */
function pyFromImports(rel, from, names) {
  const sep = from.endsWith('.') ? '' : '.';
  const modules = names
    .split(',')
    .map((n) => n.trim().split(/\s+/)[0])
    .filter((n) => /^\w+$/.test(n))
    .map((n) => `${from}${sep}${n}`);
  return [from, ...modules].map((m) => pyImport(rel, m));
}

/** `import a.b as c, d` imports a.b and d. */
const pyPlainImports = (rel, list) =>
  list
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter((d) => PY_DOTTED.test(d))
    .map((d) => pyImport(rel, d));

/** The modules a test file imports, as records `importKind` can match. */
export function importsOf(rel, text) {
  const js = [...text.matchAll(JS_IMPORT)].map((m) => jsImport(rel, m[2]));
  const from = [...text.matchAll(PY_FROM)].flatMap((m) =>
    pyFromImports(rel, m[1], m[2]),
  );
  const plain = [...text.matchAll(PY_IMPORT)].flatMap((m) =>
    pyPlainImports(rel, m[1]),
  );
  return [...js, ...from, ...plain].filter(Boolean);
}

// `vi.mock('x'`, `jest.mock<T>('x'`, `vi.mock(import('x')`.
const JS_MOCK =
  /\b(?:vi|vitest|jest)\s*\.\s*mock\s*(?:<[^;]{0,200}?>\s*)?\(\s*(?:import\s*\(\s*)?(['"`])([^'"`\n]+)\1/g;
// The real module, asked for by name: `importActual<T>('x')`, `unmock('x')`.
const JS_REAL =
  /\b(?:importActual|requireActual|unmock)\s*(?:<[^;]{0,200}?>\s*)?\(\s*(['"`])([^'"`\n]+)\1/g;
const JS_CLAUSE = /\bimport\b([^;'"]*?)\bfrom\s*(['"])([^'"\n]+)\2/g;
// A vitest factory's first parameter loads the real module.
const FACTORY_PARAM =
  /^[)\s]*,\s*(?:async\b\s*)?(?:(?:function\b[^(]*)?\(\s*([\w$]+)|([\w$]+)\s*=>)/;
const SPY = /^[)\s]*,\s*\{[^}]*\bspy\s*:\s*true/;

/** `text` with every comment and literal blanked, at the same offsets. */
function codeOnly(text) {
  let out = '';
  let at = 0;
  for (const [from, to] of opaqueSpans(text)) {
    out += text.slice(at, from) + ' '.repeat(to - from);
    at = to;
  }
  return out + text.slice(at);
}

/** Where the call whose arguments start at `i` closes. */
function callEnd(code, i) {
  let depth = 1;
  for (let j = i; j < code.length; j += 1) {
    if (code[j] === '(') depth += 1;
    else if (code[j] === ')' && (depth -= 1) === 0) return j;
  }
  return code.length;
}

/** Do a mock's remaining arguments (as code) run the real module after all? */
function runsReal(args) {
  if (SPY.test(args)) return true;
  const param = FACTORY_PARAM.exec(args);
  if (!param) return false;
  const body = args.slice(param[0].length).split(/[^\w$]+/);
  return body.includes(param[1] ?? param[2]);
}

/**
 * The modules a JS/TS test file replaces outright, as records `importKind` can
 * match. A partial mock, which runs the real module, is left out. `named` is
 * the text that says what is mocked (the factory, and what the file imports
 * from there), for a specifier that cannot be resolved to an area.
 */
export function mocksOf(rel, text) {
  if (text.search(JS_MOCK) === -1) return [];
  const code = codeOnly(text);
  const calls = (re) =>
    [...text.matchAll(re)].filter((m) => code[m.index] !== ' ');
  const idOf = (spec) => JSON.stringify(jsImport(rel, spec));
  const real = new Set(calls(JS_REAL).map((m) => idOf(m[2])));
  return calls(JS_MOCK).flatMap((m) => {
    const imp = jsImport(rel, m[2]);
    const from = m.index + m[0].length;
    // `mock(import('x'), ...)` opens a second call, closed before the factory.
    const open = /\(\s*import\s*\(/.test(m[0])
      ? code.indexOf(')', from) + 1
      : from;
    const to = callEnd(code, open);
    if (!imp || real.has(idOf(m[2])) || runsReal(code.slice(open, to)))
      return [];
    const clauses = calls(JS_CLAUSE).filter((c) => idOf(c[3]) === idOf(m[2]));
    const named = [text.slice(open, to), ...clauses.map((c) => c[1])].join(' ');
    return [{ ...imp, spec: m[2], named }];
  });
}

/**
 * Does one import name `key` (exactly, when relative) or end like `tail`?
 * Two trailing segments must agree; one is enough only off an alias root
 * (`@app/engine`), because a single bare segment is a package name.
 */
function matches(imp, key, tail) {
  if (imp.key !== null) return key !== '' && imp.key === key;
  const segs = withoutRoots(imp.segs);
  if (segs.length >= 2 && tail.length >= 2) {
    return (
      segs[segs.length - 1] === tail[tail.length - 1] &&
      segs[segs.length - 2] === tail[tail.length - 2]
    );
  }
  return imp.alias && segs.length === 1 && segs[0] === tail[tail.length - 1];
}

/** The keys an area is imported by: its module, and its directory's index. */
export function importTargets(areaPath) {
  const key = moduleKey(areaPath);
  const dirKey = moduleKey(`${dirsOf(areaPath).join('/')}/index`);
  return {
    key,
    tail: withoutRoots(key.split('/')),
    dirKey: dirKey === key ? '' : dirKey,
    dirTail: dirKey === key ? [] : withoutRoots(dirKey.split('/')),
  };
}

/**
 * How a list of imports reaches the area: 'direct' (its module), 'barrel'
 * (its directory's index, which re-exports it), or null.
 */
export function importKind(imports, ctx) {
  const t = ctx.targets;
  if (imports.some((imp) => matches(imp, t.key, t.tail))) return 'direct';
  if (
    t.dirTail.length &&
    imports.some((imp) => matches(imp, t.dirKey, t.dirTail))
  ) {
    return 'barrel';
  }
  return null;
}
