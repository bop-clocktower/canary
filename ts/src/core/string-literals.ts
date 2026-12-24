/**
 * Offset-preserving string-literal blanking for the static linter. #590.
 *
 * The linter regexes over raw source, so a `test(...)` written inside a STRING
 * is indistinguishable from one written in code. That is not a hypothetical:
 * the files most likely to embed test source in a fixture are the linters,
 * scanners and codemods -- exactly the tooling whose own tests you most want
 * read. A downstream overlay on 6.7.0 got four LINT-006 findings on one suite
 * and all four were data, not tests.
 *
 * Two narrower mechanisms already existed and #590 fell through the seam
 * between them:
 *
 * - The per-line rules blank only the lines strictly INSIDE a multi-line
 *   literal (`blankMultilineInteriors`), so one that opens AND closes on the
 *   same physical line is untouched. A `\n`-escaped fixture is one such line.
 * - The single-line `STRING_LITERAL` stripper has no backtick in its character
 *   class, and was never applied to the assertion scanners at all.
 *
 * This scanner reads the WHOLE source with a small state machine instead, so a
 * literal is handled the same way whether it spans one line or twenty.
 *
 * ## Why blanking rather than rejecting matches
 *
 * The sibling helper in canary-blackhawk / canary-savant
 * (`scripts/string-literals.mjs`) rejects a match whose start index falls
 * inside a literal, because those scanners need the anchor token to stay
 * visible -- blackhawk's BH003 matches `strftime('..%Z')` with the `%Z` inside
 * the quotes on purpose. LINT-006 has the opposite need: it bounds each test
 * body by the NEXT declaration's offset, so a phantom declaration inside a
 * string truncates a real test's body and its assertion is attributed past the
 * end. Suppressing the match is not enough; the text has to stop looking like
 * a declaration. Hence blanking, and hence a separate implementation rather
 * than a third copy of the `.mjs` helper.
 *
 * ## Invariants
 *
 * - Output has the SAME length and the SAME newline positions as the input, so
 *   every byte offset and computed line number stays valid.
 * - Only literal CONTENT is replaced (with spaces); the quote characters stay,
 *   so a rule keying off the delimiter still sees that a string was there.
 * - An UNTERMINATED literal is discarded, never applied. Blanking an unclosed
 *   run to end-of-file would silently disable every downstream rule from that
 *   point on -- the abstention shape, one layer inside the linter. A plain
 *   quote cannot cross a newline, so it is discarded there (#1313).
 *
 * The walk itself, and what it cannot tell apart, is in `literal-scan.ts`.
 */

import { isJsxPath, maskJsxText } from './jsx-text.js';
import { scanLiterals, type Span } from './literal-scan.js';

export interface BlankOptions {
  /** Recognise `#` line comments and `'''`/`\"\"\"` triple-quoted blocks. */
  python?: boolean;
  /**
   * The source is `.tsx`/`.jsx`: quotes in JSX children text are prose, not
   * delimiters (`<p>It's</p>`). Off by default, so `.ts`/`.js` are unchanged.
   */
  jsx?: boolean;
  /**
   * The file the source came from; a `.tsx`/`.jsx` path turns `jsx` on, so a
   * caller does not need to classify the file itself.
   */
  path?: string;
}

/**
 * Replace the content of every CLOSED string literal in `code` with spaces,
 * preserving length, newline positions, and the quote characters themselves.
 */
export function blankStringContent(
  code: string,
  options: BlankOptions = {},
): string {
  const read = readable(code, options);
  return blankSpans(read, scanLiterals(read, options.python === true).content);
}

/**
 * As `blankStringContent`, with every comment and the inside of every regex
 * literal blanked too, so any bracket or name left is code (#2121).
 */
export function blankNonCode(code: string, options: BlankOptions = {}): string {
  const read = readable(code, options);
  const found = scanLiterals(read, options.python === true);
  return blankSpans(read, [...found.content, ...found.skipped]);
}

/**
 * Blank the lines strictly inside each multi-line literal. Its opening and
 * closing lines stay as written, because they carry code too. For the rules
 * that read one line at a time and match on quoted text.
 */
export function blankMultilineInteriors(
  code: string,
  options: BlankOptions = {},
): string {
  const read = readable(code, options);
  const { whole } = scanLiterals(read, options.python === true);
  const inner: Span[] = [];
  // Last to close first, so an outer literal comes before those inside it: they
  // are already covered, and re-reading them is quadratic in the nesting.
  let outer = read.length;
  for (const [start, end] of whole.reverse()) {
    if (end >= outer) continue;
    outer = start;
    const text = read.slice(start, end);
    inner.push([start + text.indexOf('\n'), start + text.lastIndexOf('\n')]);
  }
  return blankSpans(read, inner);
}

/**
 * For JSX the masked text is the starting point: its children text is already
 * blanked, and masking only replaces characters with spaces, so every offset
 * and newline still lines up with the original.
 */
function readable(code: string, { jsx, path }: BlankOptions): string {
  const mask = jsx ?? (path !== undefined && isJsxPath(path));
  return mask ? maskJsxText(code) : code;
}

function blankSpans(read: string, spans: Span[]): string {
  if (spans.length === 0) return read;
  // `split('')`, not `[...code]`: spans are UTF-16 offsets, and spreading by
  // code point would collapse each surrogate pair and shift every offset (#861).
  const out = read.split('');
  for (const [start, end] of spans) {
    for (let i = start; i < end; i += 1) {
      // Newlines survive so line numbering is unchanged; everything else goes.
      if (out[i] !== '\n') out[i] = ' ';
    }
  }
  return out.join('');
}
