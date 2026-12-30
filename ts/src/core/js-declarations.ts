/**
 * Where each JS/TS test is declared. `enumerateTests` in `static-linter.ts`
 * turns these into test bodies for the linter, the vacuity scanner and the test
 * inventory.
 *
 * An unmatched declaration is worse than an unscanned one: the test above
 * absorbs its body, borrows its assertions (#1312) and takes the blame for its
 * findings (#1686, #1703). Everything here reads string-blanked source, so a
 * declaration inside a fixture is already gone and every offset still addresses
 * the untouched text (#590).
 */

import { literalEnd, scanStructure } from './js-literals.js';

type Span = [number, number];

export interface JsDeclaration {
  /** Where it begins: the `it`/`test` keyword, or the `x` before it. */
  keyword: number;
  /** The title's text, between its quotes. */
  title: Span;
  /** Just past the title's closing quote. */
  bodyStart: number;
  /** Never runs: a skip form of its own, or inside a skipped suite (#1686). */
  skipped: boolean;
}

/** A call's `(` and its title, closed by the SAME quote that opened it. */
const TITLE = String.raw`\s*\(\s*(['"${'`'}])((?:(?!\1)[\s\S])*)\1`;

/** Modifiers that keep the call a declaration, in any order. */
const MODIFIERS = String.raw`((?:\s*\.\s*(?:only|skip|concurrent|sequential|fails|failing))*)`;

// #1312: a `.only`/`.skip` modifier and a backtick title are declarations as
// well, and so are `xit`/`xtest` (#1686). A template's `${...}` survives
// blanking as code, so its title is recovered verbatim (`b ${n}`).
// `d` (hasIndices): the title is read back out of the ORIGINAL source.
const PLAIN_TEST = new RegExp(
  String.raw`(?<=^|\s)(x?)(?:it|test)${MODIFIERS}${TITLE}`.replaceAll(
    '\\1',
    '\\3',
  ),
  'dg',
);
const TITLE_HERE = new RegExp(TITLE, 'dy');

/**
 * What follows `it`, `test` or `describe` when a call comes before the one with
 * the title (#1703): a table for `.each` or vitest's `.for`, a condition for
 * `.skipIf` or `.runIf`, behind any modifiers. Then optional type arguments,
 * bounded, where an arrow type's `=>` does not close them. The match stops at
 * the `(` or backtick: only the lexer can say where the argument ends.
 */
const CHAINED =
  MODIFIERS +
  String.raw`\s*\.\s*(each|for|skipIf|runIf)\s*(?:<[^]{0,1000}?(?<!=)>\s*)?(?=[(${'`'}])`;
const CHAIN = new RegExp(
  String.raw`(?<![\w$.])(x?)(describe|it|test)${CHAINED}`,
  'g',
);
const CHAIN_ON = new RegExp(CHAINED, 'y');
const CALL_HERE = /\s*\(/y;
const MODIFIERS_HERE = new RegExp(MODIFIERS, 'y');
/** A suite with no such call: its `(` ends the match. */
const PLAIN_SUITE = new RegExp(
  String.raw`(?<![\w$.])(x?)describe${MODIFIERS}\s*\(`,
  'g',
);

/** Never runs: `xit`/`xtest`/`xdescribe`, or a `.skip` form (#1686). */
const isSkipped = (x: string, modifiers: string): boolean =>
  x !== '' || modifiers.includes('skip');

type Parens = ReadonlyMap<number, number>;

/** `it.each(TABLE)`, up to the `(` of the call that holds the title. */
interface ChainedHead {
  /** Offset of the `describe`/`it`/`test` keyword, or the `x` before it. */
  keyword: number;
  suite: boolean;
  skipped: boolean;
  /** Just past the last argument, and any modifier after it. */
  end: number;
  /** The `.each`/`.for` call, when there is one. */
  table?: { method: string; open: number; end: number };
}

/** Every such head in `code`; one whose argument never closes is left out. */
export function chainedHeads(code: string, parens: Parens): ChainedHead[] {
  return [...code.matchAll(CHAIN)].flatMap((m) => {
    const head: ChainedHead = {
      keyword: m.index,
      suite: m[2] === 'describe',
      skipped: m[1] !== '',
      end: m.index,
    };
    return readChain(code, parens, head, m) ? [head] : [];
  });
}

/** Follow the calls from the first argument on; false when one is unclosed. */
function readChain(
  code: string,
  parens: Parens,
  head: ChainedHead,
  first: RegExpExecArray,
): boolean {
  // The last two groups of a match are the modifiers and the method.
  for (let m: RegExpExecArray | null = first; m !== null;) {
    const [modifiers, method] = m.slice(-2) as [string, string];
    const open = head.end + m[0].length;
    head.end = tableEnd(code, open, parens);
    if (head.end <= 0) return false;
    if (!method.endsWith('If')) head.table = { method, open, end: head.end };
    head.skipped ||= isSkipped('', modifiers);
    CHAIN_ON.lastIndex = head.end;
    m = CHAIN_ON.exec(code);
  }
  MODIFIERS_HERE.lastIndex = head.end;
  const last = MODIFIERS_HERE.exec(code)![0];
  head.end += last.length;
  head.skipped ||= isSkipped('', last);
  return true;
}

/** Every test declaration in string-blanked `code`, in source order. */
export function jsDeclarations(code: string): JsDeclaration[] {
  // #1367: `inLineComment` reads one line, so prose on a middle line of a block
  // comment ("finish reading it (`Done`)") declared a phantom test.
  const { parens, blockComments } = scanStructure(code);
  const chained = chainedHeads(code, parens);
  const suites = skippedSuiteSpans(code, parens, chained);
  const within = (at: number, spans: Span[]) =>
    spans.some(([from, to]) => at >= from && at < to);

  const declare = (
    keyword: number,
    skipped: boolean,
    title: RegExpMatchArray,
  ): JsDeclaration => ({
    keyword,
    title: title.indices![title.length - 1]!,
    bodyStart: title.index! + title[0].length,
    skipped: skipped || within(keyword, suites),
  });
  const isCode = (d: JsDeclaration) =>
    !inLineComment(code, d.keyword) && !within(d.keyword, blockComments);

  const parameterised = chained
    .flatMap((head) => {
      if (head.suite || /\S/.test(code[head.keyword - 1] ?? '')) return [];
      TITLE_HERE.lastIndex = head.end;
      const title = TITLE_HERE.exec(code);
      return title === null ? [] : [declare(head.keyword, head.skipped, title)];
    })
    .filter(isCode);
  // Something declaration-shaped inside a table is one of its values.
  const tables = parameterised.map((d): Span => [d.keyword, d.bodyStart]);
  const plain = [...code.matchAll(PLAIN_TEST)]
    .map((m) => declare(m.index, isSkipped(m[1]!, m[2]!), m))
    .filter((d) => isCode(d) && !within(d.keyword, tables));
  return [...plain, ...parameterised].sort((a, b) => a.keyword - b.keyword);
}

/**
 * The index just past the argument opening at `open`, a `(` or a backtick, or
 * -1 when it never closes.
 */
function tableEnd(code: string, open: number, parens: Parens): number {
  if (code[open] === '`') return literalEnd(code, open, open - 1) ?? -1;
  return (parens.get(open) ?? -2) + 1;
}

/**
 * Is the JS declaration whose keyword sits at `kw` inside a comment? Line-based,
 * like `isComment`: a `//` earlier on the line, or a line opening `/*` or `*`
 * (a JSDoc body). Strings are already blanked, so a `//` in one is gone. Needed
 * once backtick titles counted (#1312): prose such as "the test (`x`)" is
 * common in comments, and a phantom declaration truncates the real body above.
 */
function inLineComment(code: string, kw: number): boolean {
  const prefix = code.slice(code.lastIndexOf('\n', kw - 1) + 1, kw);
  return prefix.includes('//') || /^\s*(?:\/\*|\*)/.test(prefix);
}

/**
 * The `(`..`)` span of every skipped suite: `describe.skip(...)`,
 * `xdescribe(...)` and their `.each` forms. A call whose `)` cannot be found
 * contributes nothing: its tests stay scanned, as before #1686, rather than
 * everything after it silently leaving the scan.
 */
function skippedSuiteSpans(
  code: string,
  parens: Parens,
  chained: ChainedHead[],
): Span[] {
  const plain = [...code.matchAll(PLAIN_SUITE)].map((m) => ({
    skipped: isSkipped(m[1]!, m[2]!),
    open: m.index + m[0].length - 1,
  }));
  const tables = chained.map((head) => {
    CALL_HERE.lastIndex = head.end;
    const call = CALL_HERE.exec(code)?.[0] ?? '';
    return { ...head, open: head.end + call.length - 1 };
  });
  return [...plain, ...tables].flatMap(({ skipped, open }): Span[] => {
    const close = parens.get(open);
    return skipped && close !== undefined ? [[open, close]] : [];
  });
}
