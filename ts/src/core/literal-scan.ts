/**
 * Finds every closed string literal in JS/TS or Python source. The blankers in
 * `string-literals.ts` decide what to do with them.
 *
 * Fidelity limits (a state machine, not a parser):
 * - Comments and regex literals are skipped, so a quote inside one (an
 *   apostrophe in a comment, the quotes in `/['"]/`) never opens a string. A
 *   `/` is a regex only where an expression may start (`regexLiteralEnd`); one
 *   misread as division can still open a phantom string, usually discarded.
 * - A Python f-string's `{...}` replacement field is CODE, like a template's
 *   `${...}` (#1704); `{{` is an escape, and the format spec after a top-level
 *   `:` is content. A spec fill of the string's OWN quote is not modelled.
 * - JSX children text is modelled only when the caller passes `jsx` (for
 *   `.tsx`/`.jsx`): see `jsx-text.ts` (#1180).
 */

import { commentEnd, regexLiteralEnd } from './js-literals.js';

/** A resolved span, half-open: [start, end). */
export type Span = [number, number];

/**
 * Closed literals: runs of content (maybe empty), and whole extents. `skipped`
 * holds what the walk stepped over: comments whole, and the inside of each
 * regex literal.
 */
interface Literals {
  content: Span[];
  whole: Span[];
  skipped: Span[];
}

/**
 * Walk `code` once and collect the spans of every literal that closes.
 *
 * The stack holds two frame kinds: a string frame (`quote` set) whose content
 * accumulates, and an interpolation frame (`interp`) for a template's
 * `${...}`, which is CODE and may itself contain strings.
 */
export function scanLiterals(code: string, python: boolean): Literals {
  const found: Literals = { content: [], whole: [], skipped: [] };
  const stack: Frame[] = [];

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i]!;
    const frame = stack[stack.length - 1];

    if (frame?.kind === 'string') {
      i = advanceInsideString(code, i, frame, found, stack);
      continue;
    }

    // Code context: top level, or inside a `${ ... }` interpolation. A quote in
    // a comment or a regex (RTL's getByText(/you don't/i)) opens nothing.
    const skipTo = commentOrRegexEnd(code, i, python);
    if (skipTo !== null) {
      const regex = !python && !'/*'.includes(code[i + 1]!);
      found.skipped.push(regex ? [i + 1, skipTo - 1] : [i, skipTo]);
      i = skipTo - 1;
      continue;
    }

    const opener = readOpener(code, i, python);
    if (opener !== null) {
      stack.push(stringFrame(code, i, opener, python));
      i += opener.length - 1;
      continue;
    }

    if (frame?.kind === 'interp') advanceInsideInterp(ch, i, frame, stack);
  }

  // Anything still open never closed. Discard it -- see the header.
  return found;
}

/**
 * A string frame accumulates content; an interpolation frame is CODE and may
 * nest strings of its own. Splitting them keeps `depth` off the string case,
 * where brace nesting has no meaning.
 */
type Frame =
  | {
      kind: 'string';
      quote: string;
      open: number;
      start: number;
      fstring?: boolean;
    }
  | { kind: 'interp'; depth: number; field?: boolean };
type Interp = Extract<Frame, { kind: 'interp' }>;

/**
 * One character of a template's `${ ... }` (or an f-string field, below). Only
 * braces matter: the rest is code the main loop already handles.
 * Lives apart from the walk so brace bookkeeping cannot leak into it.
 */
function advanceInsideInterp(ch: string, i: number, f: Interp, stack: Frame[]) {
  if (f.field === true) return advanceInsideField(ch, i, f, stack);
  if (ch === '{') f.depth += 1;
  else if (ch === '}' && f.depth > 0) f.depth -= 1;
  else if (ch === '}') resumeString(i, stack);
}

/**
 * An f-string field: brackets nest, and a `:` at depth 0 starts the format
 * spec, which is CONTENT -- its fill may be a quote (`f"{v:'>10}"`), and read
 * as code that quote opened a phantom string. The string resumes at the spec.
 */
function advanceInsideField(ch: string, i: number, f: Interp, stack: Frame[]) {
  if ('([{'.includes(ch)) f.depth += 1;
  else if (')]}'.includes(ch) && f.depth > 0) f.depth -= 1;
  else if (ch === '}' || (ch === ':' && f.depth === 0)) resumeString(i, stack);
}

/** Close an interpolation: the enclosing string resumes after `i`. */
function resumeString(i: number, stack: Frame[]): void {
  stack.pop();
  const enclosing = stack[stack.length - 1];
  if (enclosing?.kind === 'string') enclosing.start = i + 1;
}

/**
 * Handle one character while inside a string frame. Returns the index the main
 * loop should continue FROM (it will be incremented), so escape pairs and
 * multi-character delimiters are consumed atomically.
 */
function advanceInsideString(
  code: string,
  i: number,
  frame: Extract<Frame, { kind: 'string' }>,
  found: Literals,
  stack: Frame[],
): number {
  const ch = code[i]!;

  // An escaped character is content and can never close the literal. Python
  // raw strings are not modelled; treating `\` as an escape there costs at
  // most a suppressed match, never a fabricated one.
  if (ch === '\\') return code.startsWith('\r\n', i + 1) ? i + 2 : i + 1;

  if (code.startsWith(frame.quote, i)) {
    found.content.push([frame.start, i]);
    found.whole.push([frame.open, i]);
    stack.pop();
    return i + frame.quote.length - 1;
  }

  // Unterminated: run on, it would pair with the next literal's opener and
  // read every string after it inside out (#1313).
  if (ch === '\n' && (frame.quote === "'" || frame.quote === '"')) stack.pop();

  // Template interpolation closes the current content run and opens code.
  if (frame.quote === '`' && ch === '$' && code[i + 1] === '{') {
    found.content.push([frame.start, i]);
    stack.push({ kind: 'interp', depth: 0 });
    return i + 1;
  }

  // An f-string field opens on `{`; `{{` is an escaped brace, content (#1704).
  if (frame.fstring === true && ch === '{') {
    if (code[i + 1] === '{') return i + 1;
    found.content.push([frame.start, i]);
    stack.push({ kind: 'interp', depth: 0, field: true });
  }

  return i;
}

/** A string frame; an `f`/`rf`/`fr` token prefix makes `{...}` code (#1704). */
function stringFrame(code: string, i: number, quote: string, py: boolean) {
  const prefix = code.slice(Math.max(0, i - 3), i);
  const fstring = py && /(?:^|\W)(?:[fF][rR]?|[rR][fF])$/.test(prefix);
  const start = i + quote.length;
  return { kind: 'string' as const, quote, open: i, start, fstring };
}

/**
 * The index just past a comment or regex at `i`. Python has only `#`: its
 * `//` is floor division, and read as a comment it hid a triple quote opened
 * later on the line, so that string's content was scanned as code.
 */
function commentOrRegexEnd(code: string, i: number, python: boolean) {
  if (!python) return commentEnd(code, i) ?? regexLiteralEnd(code, i);
  if (code[i] !== '#') return null;
  const nl = code.indexOf('\n', i);
  return nl === -1 ? code.length : nl;
}

/**
 * Return the delimiter opening at `i`, longest first so a Python triple quote
 * is never mistaken for an empty string followed by an opener.
 */
function readOpener(code: string, i: number, python: boolean): string | null {
  const ch = code[i]!;
  if (ch === '`') return python ? null : ch;
  if (ch !== "'" && ch !== '"') return null;
  return python && code.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
}
