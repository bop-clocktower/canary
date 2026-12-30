// jsdecls -- where a JS/TS text declares its tests and suites (#2126).
//
// diffscan reads a diff line by line, with JS_DECL and JS_SKIP: the title must
// follow the call on its own line. This reads whole texts, for what a line
// cannot show: a parameterised test (`it.each(table)('t')`, `.for`, a tagged
// template), whose title follows its table, and a title on the next line. Those
// are the `extra` declarations; the others stay the line patterns' to report,
// so that a plain test keeps the row it always had.
//
// The engine solves the same for its linter in ts/src/core/js-declarations.ts;
// skills are self-contained, so this is katana's own.

import {
  commentEnd,
  literalEnd,
  quotedEnd,
} from '../../../lib/js-literals.mjs';

export const JS_EXT = /\.(?:[cm]?[jt]sx?)$/;
export const JS_DECL =
  /\b(?:describe|context|it|test)(?:\.\w+)?\s*\(\s*(['"`])(.*?)\1/;
export const JS_SKIP =
  /\b(xit|xdescribe|fit|fdescribe|(?:it|test|describe|context)\.(?:skip|only|fixme))\s*\(\s*(['"`])(.*?)\2/g;

/** What a call may start with; `x` and `f` are jasmine's skip and focus. */
const CALL =
  /(?<![\w$])([xf]?)(describe|context|it|test)(?=\s*[.(]|\s*\/[/*])/g;
const SEGMENT = /\.\s*(\w+)/y;
/** A segment that takes arguments of its own before the title's call. */
const TABLE = new Set(['each', 'for']);
const CONDITION = new Set(['skipIf', 'runIf']);
/** Type arguments, bounded; an arrow type's `=>` does not close them. */
const TYPES = /\s*<[^]{0,1000}?(?<!=)>\s*(?=[(`])/y;
const MUTES = new Set(['skip', 'only', 'fixme']);
const NAMES = new Set(['describe', 'context', 'it', 'test']);
/**
 * Every `.name` that leaves the call a declaration. `context.request.get('/a')`
 * is a call on a Playwright fixture and `test.step('s')` a part of a test, so
 * a name that is not here ends the reading: the line patterns judge the call.
 */
const MODIFIERS = new Set([
  ...TABLE,
  ...CONDITION,
  ...MUTES,
  ...NAMES,
  ...['todo', 'fail', 'fails', 'failing', 'slow'],
  ...['concurrent', 'sequential', 'serial', 'parallel', 'shuffle'],
]);
/** The end of a table whose start the hunk does not show: `])('title'`. */
const TABLE_END = /^[ \t]*(?:\][^()\n]*\)|\)|`)\s*\(\s*(?=['"`])/gm;

/**
 * The comments and literals of `code` as sorted [start, end) spans, and where
 * each `(` outside them closes: the index just past its `)`.
 */
function structureOf(code) {
  const spans = [];
  const closes = new Map();
  const open = [];
  let last = -1;
  for (let i = 0; i < code.length; i += 1) {
    if (/\s/.test(code[i])) continue;
    const comment = commentEnd(code, i);
    const end = comment ?? literalEnd(code, i, last);
    if (end === null) {
      if (code[i] === '(') open.push(i);
      else if (code[i] === ')' && open.length) closes.set(open.pop(), i + 1);
      last = i;
      continue;
    }
    spans.push([i, end]);
    if (comment === null) last = end - 1;
    i = end - 1;
  }
  return { spans, closes };
}

/** [start, end) of every comment and literal in `code`, in order. */
export const opaqueSpans = (code) => structureOf(code).spans;

/** Is `index` executable code, outside every span? Spans are sorted. */
export function inCode(spans, index) {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [from, to] = spans[mid];
    if (index < from) hi = mid - 1;
    else if (index >= to) lo = mid + 1;
    else return false;
  }
  return true;
}

/** Past the whitespace and comments at `i`. */
function skipTrivia(code, i) {
  let at = i;
  for (;;) {
    while (at < code.length && /\s/.test(code[at])) at += 1;
    const end = commentEnd(code, at);
    if (end === null) return at;
    at = end;
  }
}

/** Just past the arguments (or tagged template) at `i`, or -1. */
function pastArguments(code, i, closes) {
  TYPES.lastIndex = i;
  const at = skipTrivia(code, TYPES.exec(code) ? TYPES.lastIndex : i);
  if (code[at] === '`') return literalEnd(code, at, at - 1);
  return closes.get(at) ?? -1;
}

/**
 * The `.name` segments of a call from `i`, and where they end: `at` is -1 when
 * the arguments of one do not close in this text.
 */
function readChain(code, i, closes) {
  const mods = [];
  const chain = { mods, each: false };
  let at = skipTrivia(code, i);
  while (at >= 0 && code[at] === '.') {
    SEGMENT.lastIndex = at;
    const name = SEGMENT.exec(code)?.[1];
    if (!MODIFIERS.has(name)) return null;
    at = SEGMENT.lastIndex;
    if (TABLE.has(name)) chain.each = true;
    else mods.push(name);
    if (TABLE.has(name) || CONDITION.has(name))
      at = pastArguments(code, at, closes);
    if (at >= 0) at = skipTrivia(code, at);
  }
  return { ...chain, at };
}

/**
 * The title that starts at `at`, or null. `name` is what JS_DECL would read, up
 * to the first quote, so that one test has one name however it is laid out;
 * `title` has the escapes taken out, and tells titles apart.
 */
function readTitle(code, at) {
  const quote = code[at];
  if (!/['"`]/.test(quote ?? '')) return null;
  const end =
    quote === '`' ? literalEnd(code, at, at - 1) : quotedEnd(code, at);
  if (end - at < 2 || code[end - 1] !== quote) return null;
  const nameEnd = code.indexOf(quote, at + 1);
  const title = code.slice(at + 1, end - 1).replace(/\\(['"`\\])/g, '$1');
  return { name: code.slice(at + 1, nameEnd), title, nameEnd, titleEnd: end };
}

/** `it.skip`, `describe.only`, `xit`: the marker as JS_SKIP reads it, or ''. */
function markerOf(prefix, base, mods) {
  if (prefix) return `${prefix}${base}`;
  const mute = mods.find((m) => MUTES.has(m));
  return mute ? `${base}.${mute}` : '';
}

/** Is this declaration one that JS_DECL does not see on its line? */
function isExtra(code, start, { prefix, each, name, nameEnd }) {
  if (each) return true;
  const text = code.slice(start, nameEnd + 1);
  if (text.includes('\n')) return true;
  return !prefix && JS_DECL.exec(text)?.[2] !== name;
}

/**
 * The declaration that a CALL match starts, null when it is none, or 'cut' when
 * the text ends before its title.
 */
function readCall(code, m, closes) {
  const start = m.index;
  const chain = readChain(code, start + m[0].length, closes);
  if (chain === null) return null;
  if (chain.at < 0) return 'cut';
  const open = chain.at;
  if (open < code.length && code[open] !== '(') return null;
  const titleAt = skipTrivia(code, open + 1);
  if (titleAt >= code.length) return 'cut';
  const title = readTitle(code, titleAt);
  if (title === null) return null;
  const [, prefix, word] = m;
  const base = [word, ...chain.mods].findLast((n) => NAMES.has(n));
  const decl = { start, titleAt, prefix, each: chain.each, ...title };
  return {
    ...decl,
    end: closes.get(open) ?? title.titleEnd,
    callee: [prefix + word, ...chain.mods].join('.'),
    marker: markerOf(prefix, base, chain.mods),
    // `/re/.test('x')` and `page.it('x')`; node's `t.test('x')` is a test.
    member:
      code[start - 1] === '.' && !/\bt\.$/.test(code.slice(start - 3, start)),
    extra: isExtra(code, start, decl),
  };
}

/**
 * Every call in `code` that `keep` accepts, read: the declarations, and how
 * many are `cut`. `test.describe('t')` is one, though `describe` starts one too.
 */
function readCalls(code, closes, keep) {
  const byTitle = new Map();
  let cut = 0;
  for (const m of code.matchAll(CALL)) {
    const call = keep(m.index) ? readCall(code, m, closes) : null;
    if (call === 'cut') cut += 1;
    else if (call && !byTitle.has(call.titleAt))
      byTitle.set(call.titleAt, call);
  }
  return { byTitle, cut };
}

/** Give each declaration its 1-based line, `first` being that of `code`. */
function numberLines(code, decls, first) {
  let line = first;
  let next = code.indexOf('\n');
  for (const d of decls) {
    while (next >= 0 && next < d.start) {
      line += 1;
      next = code.indexOf('\n', next + 1);
    }
    d.line = line;
  }
  return decls;
}

/**
 * Every test and suite `code` declares, in order. A comment, a string or a
 * template holds none: it is fixture text.
 */
export function jsDeclarations(code) {
  const { spans, closes } = structureOf(code);
  const { byTitle } = readCalls(code, closes, (at) => inCode(spans, at));
  return numberLines(code, [...byTitle.values()], 1);
}

/** The declarations whose table starts above the hunk: `])('title'`. */
function tableEnds(code, known) {
  return [...code.matchAll(TABLE_END)].flatMap((m) => {
    const titleAt = m.index + m[0].length;
    const title = known.has(titleAt) ? null : readTitle(code, titleAt);
    const rest = { start: m.index, titleAt, end: titleAt, marker: '' };
    return title ? [{ ...rest, ...title, each: true, extra: true }] : [];
  });
}

/**
 * The same for the lines of one hunk, which may start inside anything, so that
 * nothing is left out as fixture text. `cut` counts the calls whose title the
 * hunk does not reach.
 */
export function hunkDeclarations(code, line) {
  const { closes } = structureOf(code);
  const { byTitle, cut } = readCalls(code, closes, () => true);
  const decls = [...byTitle.values(), ...tableEnds(code, byTitle)];
  decls.sort((a, b) => a.start - b.start);
  return { decls: numberLines(code, decls, line), cut };
}
