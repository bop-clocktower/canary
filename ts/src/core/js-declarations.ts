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

import { commentEnd, literalEnd, scanStructure } from './js-literals.js';

type Span = [number, number];

export interface JsDeclaration {
  /** Where the declaration begins, with the whitespace before it. */
  start: number;
  /** Offset of the `it`/`test` keyword. */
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

// #1312: a `.only`/`.skip` modifier and a backtick title are declarations as
// well, and so are `xit`/`xtest` (#1686). A template's `${...}` survives
// blanking as code, so its title is recovered verbatim (`b ${n}`).
// `d` (hasIndices): the title is read back out of the ORIGINAL source.
const PLAIN = /(?:^|\s)(?:x(?:it|test)|(?:it|test)(?:\.(?:only|skip))?)/;
const PLAIN_TEST = new RegExp(PLAIN.source + TITLE, 'dg');

/**
 * What follows `it`, `test` or `describe` when a table supplies the cases
 * (#1703): `.each` or vitest's `.for` (group 1), behind any modifiers, then
 * optional type arguments, bounded, where an arrow type's `=>` does not close
 * them. The match stops at the table's `(` or backtick: only the lexer can say
 * where a table ends.
 */
const EACH =
  String.raw`(?:\s*\.\s*(?:only|skip|concurrent|sequential|fails|failing))*` +
  String.raw`\s*\.\s*(each|for)\s*(?:<[^]{0,1000}?(?<!=)>\s*)?(?=[(${'`'}])`;
const PARAMETERISED_TEST = new RegExp(
  String.raw`(?:^|\s)(?:it|test)${EACH}`,
  'g',
);
/** The same for suites too, wherever the call stands. */
export const EACH_CALL = new RegExp(
  String.raw`(?<![\w$.])(?:describe|it|test)${EACH}`,
  'g',
);
const TITLE_HERE = new RegExp(TITLE, 'dy');

/** A declaration that is itself skipped: `xit`/`xtest`, or a `.skip` form. */
const SKIPPED_DECL = /^\s*(?:x|[^<(]*?\.\s*skip\b)/;
/** A suite whose every test is skipped (#1686): its call's `(` ends the match. */
const SKIPPED_SUITE = /(?<![\w.$])(?:describe\.skip|xdescribe)\s*\(/g;

/** Every test declaration in string-blanked `code`, in source order. */
export function jsDeclarations(code: string): JsDeclaration[] {
  // #1367: `inLineComment` reads one line, so prose on a middle line of a block
  // comment ("finish reading it (`Done`)") declared a phantom test.
  const { parens, blockComments } = scanStructure(code);
  const suites = skippedSuiteSpans(code);
  const within = (at: number, spans: Span[]) =>
    spans.some(([from, to]) => at >= from && at < to);

  const declare = (m: RegExpMatchArray, title: RegExpMatchArray) => {
    const start = m.index!;
    const keyword = start + (/^\s/.test(m[0]) ? 1 : 0);
    return {
      start,
      keyword,
      title: title.indices![2]!,
      bodyStart: title.index! + title[0].length,
      skipped: SKIPPED_DECL.test(m[0]) || within(start, suites),
    };
  };
  const isCode = (d: JsDeclaration) =>
    !inLineComment(code, d.keyword) && !within(d.keyword, blockComments);

  const parameterised = [...code.matchAll(PARAMETERISED_TEST)]
    .flatMap((m) => {
      const end = tableEnd(code, m.index + m[0].length, parens);
      TITLE_HERE.lastIndex = end;
      const title = end < 0 ? null : TITLE_HERE.exec(code);
      return title === null ? [] : [declare(m, title)];
    })
    .filter(isCode);
  // Something declaration-shaped inside a table is one of its values.
  const tables = parameterised.map((d): Span => [d.start, d.bodyStart]);
  const plain = [...code.matchAll(PLAIN_TEST)]
    .map((m) => declare(m, m))
    .filter((d) => isCode(d) && !within(d.keyword, tables));
  return [...plain, ...parameterised].sort((a, b) => a.start - b.start);
}

/**
 * The index just past the `.each`/`.for` table opening at `open`, a `(` or a
 * backtick, or -1 when it never closes.
 */
export function tableEnd(
  code: string,
  open: number,
  parens: ReadonlyMap<number, number>,
): number {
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
 * The `(`..`)` span of every `describe.skip(...)`/`xdescribe(...)` call. A call
 * whose `)` cannot be found contributes nothing: its tests stay scanned, as
 * before #1686, rather than everything after it silently leaving the scan.
 */
function skippedSuiteSpans(code: string): Span[] {
  const spans: Span[] = [];
  for (const m of code.matchAll(SKIPPED_SUITE)) {
    if (inLineComment(code, m.index)) continue;
    const open = m.index + m[0].length - 1;
    const close = closingParenOf(code, open);
    if (close >= 0) spans.push([open, close]);
  }
  return spans;
}

/**
 * The `)` balancing the `(` at `open` in string-blanked code, or -1. Comments
 * and string, template and regex literals are stepped over, so a paren in one
 * (`/\(/`, `// (`) cannot unbalance the count.
 */
function closingParenOf(code: string, open: number): number {
  let depth = 0;
  let last = -1;
  for (let i = open; i < code.length; i += 1) {
    const end = commentEnd(code, i) ?? literalEnd(code, i, last);
    if (end !== null) {
      i = end - 1;
      continue;
    }
    const c = code[i]!;
    if (c === '(') depth += 1;
    else if (c === ')' && (depth -= 1) === 0) return i;
    if (!/\s/.test(c)) last = i;
  }
  return -1;
}
