// jsskips -- every skip-shaped call in one JS/TS test file, sorted into a
// bucket (#1319). Nothing skip-shaped may go unreported:
//
//   static    off whatever the run looks like: `it.skip('t')`, `xit`, and a
//             "condition" that is a literal (`skipIf(true)`, `runIf(false)`,
//             `test.skip(true, why)`, `test.fixme(!0)`, `test.skip(() => true)`),
//             or an argument-less `test.skip()` muting its file or test.
//   exempt    decided by the run: `skipIf(cond)`, `runIf(cond)`,
//             Playwright `test.skip(cond, why)` -- environment gates.
//   focused   `.only`, `fit`, `fdescribe`: a committed focus mutes every OTHER
//             test in its scope, so it fails the check on its own.
//
// Title-bearing static skips use JS_SKIP and jsdecls.mjs, as katana records
// them, so the identity (file, test) is the one a recorded row carries. The
// file is lexed once (lib/js-literals.mjs): a call inside a comment, string or
// template literal is fixture text, not a skip.

import {
  JS_DECL,
  JS_EXT,
  JS_SKIP,
  inCode,
  jsDeclarations,
  opaqueSpans,
} from './jsdecls.mjs';

// So skipscan.mjs takes both over one module edge.
export { JS_EXT };

const FOCUS = /^(?:fit|fdescribe|.*\.only)$/;

/** One argument list, allowing one level of nested parens (`() => true`). */
const ARGS = String.raw`((?:[^()]|\([^()]*\))*)`;

/** vitest/jest `x.skipIf(arg)` / `x.runIf(arg)`, with its title when it has one. */
const CALL_IF = new RegExp(
  String.raw`\b((?:it|test|describe)(?:\.\w+)*\.(skipIf|runIf))\s*\(${ARGS}\)` +
    String.raw`(?:\s*\(\s*(['"\x60])(.*?)\4)?`,
  'g',
);

/** Playwright `test.skip(arg, ...)` / `test.fixme(...)` whose first arg is not a title. */
const PW_CALL = new RegExp(
  String.raw`\b(test(?:\.describe)?\.(?:skip|fixme))\s*\(\s*(?![\s'"\x60])((?:[^(),]|\([^()]*\))*)`,
  'g',
);

const DECL = new RegExp(JS_DECL.source, 'g');

const TRUTHY = /^(?:true|!0|!false|1|\(\)\s*=>\s*true)$/;
const FALSY = /^(?:false|!1|!true|0|\(\)\s*=>\s*false)$/;

/** Does a vitest `skipIf`/`runIf` argument skip unconditionally? */
const ifIsStatic = (kind, arg) =>
  kind === 'skipIf' ? TRUTHY.test(arg) : FALSY.test(arg);

/** Does a Playwright `skip(arg)` skip unconditionally? No argument mutes too. */
const pwIsStatic = (arg) => arg === '' || TRUTHY.test(arg);

/** The file's code-level matches of `re`, each with its 1-based line. */
function codeMatches(ctx, re) {
  return [...ctx.text.matchAll(re)]
    .filter((m) => inCode(ctx.spans, m.index))
    .map((m) => ({ m, line: ctx.lineOf(m.index) }));
}

/** The title of the nearest declaration before `index`: the muted test. */
function enclosingTitle(ctx, index) {
  let title = '(file)';
  for (const d of ctx.decls) {
    if (d.at >= index) break;
    title = d.name;
  }
  return title;
}

function titledSkips(ctx, out) {
  const add = (line, test, marker) =>
    (FOCUS.test(marker) ? out.focused : out.skips).push({
      file: ctx.file,
      line,
      test,
      marker,
    });
  const seen = new Set();
  for (const { m, line } of codeMatches(ctx, JS_SKIP)) {
    seen.add(m.index + m[0].length);
    add(line, m[3], m[1]);
  }
  for (const d of ctx.extras)
    if (d.marker && !seen.has(d.nameEnd + 1)) add(d.line, d.name, d.marker);
}

function ifSkips(ctx, out) {
  for (const { m, line } of codeMatches(ctx, CALL_IF)) {
    const arg = m[3].trim();
    if (!ifIsStatic(m[2], arg)) out.exempt += 1;
    else {
      const own = ctx.extras.find((d) => d.start === m.index)?.name;
      const test = m[5] ?? own ?? enclosingTitle(ctx, m.index);
      out.skips.push({ file: ctx.file, line, test, marker: `${m[1]}(${arg})` });
    }
  }
}

function playwrightSkips(ctx, out) {
  for (const { m, line } of codeMatches(ctx, PW_CALL)) {
    const arg = m[2].trim();
    if (!pwIsStatic(arg)) out.exempt += 1;
    else {
      const test = enclosingTitle(ctx, m.index);
      out.skips.push({ file: ctx.file, line, test, marker: `${m[1]}(${arg})` });
    }
  }
}

/**
 * Every skip-shaped call in one JS/TS file, bucketed.
 * @returns {{skips: object[], focused: object[], exempt: number}}
 */
export function jsSkips(file, text) {
  const spans = opaqueSpans(text);
  const extras = jsDeclarations(text).filter((d) => d.extra && !d.member);
  const plain = [...text.matchAll(DECL)].filter((d) => inCode(spans, d.index));
  const decls = [
    ...plain.map((d) => ({ at: d.index, name: d[2] })),
    ...extras.map((d) => ({ at: d.start, name: d.name })),
  ];
  const ctx = {
    file,
    text,
    spans,
    lineOf: (i) => text.slice(0, i).split('\n').length,
    extras,
    decls: decls.sort((a, b) => a.at - b.at),
  };
  const out = { skips: [], focused: [], exempt: 0 };
  titledSkips(ctx, out);
  ifSkips(ctx, out);
  playwrightSkips(ctx, out);
  out.skips.sort((a, b) => a.line - b.line);
  return out;
}
