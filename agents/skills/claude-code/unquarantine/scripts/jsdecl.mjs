// jsdecl -- the tests and suites a JS/TS file declares, for markers.mjs, each
// with the call that declares it (`it.skip`) and its tags.

import { jsDeclarations as readDeclarations } from '../../katana/scripts/jsdecls.mjs';

/** Declarations with a literal title; the title may start on the next line. */
const JS_DECL =
  /\b((?:test|it|describe|context|xit|xtest|xdescribe)(?:\.\w+)*)\s*\(\s*(['"`])((?:\\.|(?!\2)[^\\])*?)\2/gs;
/** Vitest's conditional skips: `it.skipIf(cond)('t', ...)`, `describe.runIf(cond)('t', ...)`. */
const JS_COND =
  /\b((?:test|it|describe)\.(?:skipIf|runIf))\([^)]*\)\s*\(\s*(['"`])((?:\\.|(?!\2)[^\\])*?)\2/gs;

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

/**
 * The tags in a Playwright details object right after a title:
 * `test('t', { tag: '@x' }, ...)` or `{ tag: ['@x', '@y'] }`. Read up to the
 * test body, so a nested `annotation: {...}` does not cut it short.
 */
function detailTags(masked, from) {
  const after = masked.slice(from, from + 400);
  if (!/^\s*,\s*\{/.test(after)) return [];
  const head = after.split(/=>|\bfunction\b/)[0];
  const tag = /\btag\s*:\s*(\[[^\]]*\]|(['"`])[^'"`]*\2)/.exec(head);
  return tag
    ? [...tag[1].matchAll(/(['"`])([^'"`]*)\1/g)].map((m) => m[2])
    : [];
}

/** `it.skip.each(table)('t')` and the like: katana records them (#2126). */
const parameterised = (masked) =>
  readDeclarations(masked)
    .filter((d) => d.each && !d.member)
    .map((d) => ({
      index: d.start,
      callee: d.callee,
      title: masked.slice(d.titleAt + 1, d.titleEnd - 1),
      end: d.titleEnd,
    }));

/** Every JS declaration in `masked`: callee, title, details tags, 1-based line. */
export function jsDeclarations(masked) {
  const plain = [...masked.matchAll(JS_DECL), ...masked.matchAll(JS_COND)];
  return [
    ...plain.map((m) => ({
      index: m.index,
      callee: m[1],
      title: m[3],
      end: m.index + m[0].length,
    })),
    ...parameterised(masked),
  ]
    .sort((a, b) => a.index - b.index)
    .map(({ index, callee, title, end }) => ({
      callee,
      title,
      tags: detailTags(masked, end),
      line: lineAt(masked, index),
    }));
}
