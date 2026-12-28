/**
 * The comment and literal lexing shared by the guardian passes that read source
 * text: the type-only detector and the continuation lexer. One copy, because
 * passes that disagree would read the same `/` two ways (#1515).
 */

import { splitLines } from '../types.js';

/** Comment state carried across lines. */
interface CommentScan extends Literals {
  inBlock: boolean;
  /** The code before the current position, for {@link startsRegex}. */
  before: string;
  /** True once a regex has been guessed on the current line. */
  guessed: boolean;
  /** The rest of the line stays code, comment text included. */
  kept: boolean;
  /** No `/` before this index of the line opens a comment or a regex. */
  slashFrom: number;
}

/**
 * Drop `//` and `/* *\/` comments so keywords inside prose never count.
 *
 * There are two readings, and neither is safe alone. The `whole` one carries
 * templates across lines and allows for a regex after `)` (#1565, #1553), but
 * one backtick that opens nothing (JSX text) swaps template text and code for
 * the rest of the file, and a glob in a template then opens a comment. The
 * other starts every line afresh, so it recovers on the next line but misreads
 * a real multi-line template. A caller for which a dropped line is a hidden
 * one has to take both, see `attributeLines`.
 */
export function stripComments(source: string, whole = true): string {
  const scan: CommentScan = {
    inBlock: false,
    before: '',
    guessed: false,
    kept: false,
    slashFrom: 0,
    open: [],
    whole,
  };
  return splitLines(source)
    .map((line) => {
      const out = stripLine(line, scan);
      endLine(out, scan);
      if (!whole) scan.open = [];
      return out;
    })
    .join('\n');
}

/**
 * `line` without its comments, in one forward pass.
 *
 * After a regex guess on the line, a `/*` opens a block only if its `*\/` is on
 * the same line; otherwise the rest of the line stays code (#1583). A division
 * misread as a regex can close on the first `/` of a real `//`, and the
 * comment's own slashes then pair off to expose a `/*` (`'x' / b; // a/b/*.ts`),
 * which blanked every line to the next `*\/`. Gating the block, not the guess,
 * keeps a real `/re/// note` stripped. The cost: a real multi-line comment after
 * a real regex leaves its later lines as code. That is mostly noise, but inside
 * a statement the kept text can split it and leave its tail unattributed.
 */
function stripLine(line: string, scan: CommentScan): string {
  let out = '';
  let i = 0;
  scan.guessed = false;
  scan.kept = false;
  scan.slashFrom = 0;
  while (i < line.length) {
    if (scan.inBlock) {
      const end = line.indexOf('*/', i);
      if (end === -1) return out;
      scan.inBlock = false;
      i = end + 2;
      continue;
    }
    const start = commentStart(line, i, scan);
    out += line.slice(i, start);
    const block = line[start + 1] === '*';
    const gated = block && scan.guessed && !line.includes('*/', start + 2);
    if (scan.kept || gated) return out + line.slice(start);
    if (!block) return out;
    scan.inBlock = true;
    i = start + 2;
  }
  return out;
}

/**
 * Index of the first `//` or `/*` at or after `from` that is NOT inside a
 * string or regex literal, or the line's length.
 *
 * A glob-typed literal such as `'**\/*.test.ts'` is ordinary in a types file;
 * read as a comment opener, its `/*` blanked every following line, so runtime
 * code after it was never judged and the module was wrongly suppressed. A
 * regex has the same shape (`/^\.\//`, #1515), and so has the text of a
 * template, on any of its lines (#1565).
 *
 * The comment check comes first because no regex can start with `//` or `/*`.
 * That makes a stale regex context harmless at the common `'x' // note`.
 *
 * After a guessed regex with a quote in it, the rest stays code. If the guess
 * was wrong, its end sits inside a string and the next quote opens rather than
 * closes, which exposes a `/*` that really is string text. Reading it as
 * division instead does the same to a real `/'/`. Neither reading can be trusted
 * here, so nothing later on the line counts as a comment. The same goes for a
 * guess that never closes: it was a division, perhaps inside a comment.
 */
function commentStart(line: string, from: number, scan: CommentScan): number {
  for (let i = from; i < line.length; i++) {
    const literal = stepLiteral(line, i, scan);
    if (literal !== null) {
      i = literal;
    } else if (i < scan.slashFrom) {
      scan.before = afterCode(scan.before, line[i]!);
    } else if (opensComment(line, i)) {
      return i;
    } else if (startsRegex(line[i]!, scan.before)) {
      i = guessRegex(line, i, scan);
      if (scan.kept && !scan.whole) return line.length;
    } else {
      if (line[i] === '/' && scan.whole) i = doubtDivision(line, i, scan);
      scan.before = afterCode(scan.before, line[i]!);
    }
  }
  return line.length;
}

/** Take the `/` at `i` for a regex: the index of the last character it covers. */
function guessRegex(line: string, i: number, scan: CommentScan): number {
  const end = skipRegex(line, i);
  const closed = end < line.length;
  scan.guessed = true;
  scan.kept = !closed || hasQuote(line, i, end);
  // Not tried again at the next `/`, which would make the scan quadratic.
  if (!closed) scan.slashFrom = end;
  return closed ? end : i;
}

/**
 * The `/` at `i` reads as division, but after a `)` or a keyword the rule lacks
 * it may open a regex. If one could close on this line, no comment opens before
 * its end: `if (x) /a\/*b/.test(y);` blanked every line to the next `*\/`
 * (#1553). A real comment is not inside that span, its own `/` ends it.
 */
function doubtDivision(line: string, i: number, scan: CommentScan): number {
  if (!/[)a-z]$/.test(scan.before)) return i; // `2 /`, `] /`: only division
  const end = skipRegex(line, i);
  scan.slashFrom = end;
  if (end === line.length || opensComment(line, end)) return i;
  // Stepped over one by one, a quote in the span would open a string.
  return hasQuote(line, i, end) ? end : i;
}

const QUOTES: ReadonlySet<string> = new Set(["'", '"', '`']);
const COMMENT_SECOND: ReadonlySet<string> = new Set(['/', '*']);

/** True if a `//` or `/*` begins at `text[i]`. */
function opensComment(text: string, i: number): boolean {
  return text[i] === '/' && COMMENT_SECOND.has(text[i + 1] ?? '');
}

/** The token before a `/` that makes it a regex literal, not division. */
const REGEX_BEFORE = /(?:^|[=([,:?!&|{};+\-*%<>~^]|\breturn|\btypeof)$/;

/**
 * True if the `ch` that follows the code `before` opens a regex literal.
 *
 * The one rule for both passes over a file, here and in the continuation
 * lexer: passes that disagree would read the same `/` two ways. It is a guess.
 *
 * A division read as a regex usually keeps comment text as code. When the
 * guess crosses a quote, {@link commentStart} stops looking for comments; when
 * it pairs off the first `/` of a real `//` and exposes a `/*`
 * (`'x' / b; // a/b/*.ts`), `stripLine` keeps that `/*` as code unless it
 * closes on the line (#1583).
 *
 * A regex read as division (after `)`, or a keyword the rule lacks) keeps its
 * text too in the whole reading, see {@link doubtDivision}. The type-only detector fails closed on
 * both, see `stepCode` in `type-only.ts`.
 */
export function startsRegex(ch: string, before: string): boolean {
  return ch === '/' && REGEX_BEFORE.test(before);
}

/** Index of a regex literal's closing `/` (or the line end) from its opening. */
export function skipRegex(code: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < code.length; i++) {
    const ch = code[i]!;
    if (ch === '\\') i++;
    else if (ch === '[' || ch === ']') inClass = ch === '[';
    else if (ch === '/' && !inClass) return i;
  }
  return code.length;
}

/** True if an unescaped quote sits between a regex's `start` and `end`. */
function hasQuote(code: string, start: number, end: number): boolean {
  for (let i = start + 1; i < end; i++) {
    if (code[i] === '\\') i++;
    else if (QUOTES.has(code[i]!)) return true;
  }
  return false;
}

/** The context for {@link startsRegex} once the code character `ch` is read. */
export function afterCode(before: string, ch: string): string {
  return ch.trim() === '' ? before : (before + ch).slice(-8);
}

/** The literals open at the current position. */
export interface Literals {
  /** Innermost last: a quote, or a `${` hole's brace depth. */
  open: (string | number)[];
  /** Read `${}` holes as code and continue strings; else templates are flat. */
  whole: boolean;
}

/**
 * Consume `line[i]` if it belongs to a literal: the last index consumed, or
 * `null` when it is code. The code in a template's `${...}` hole is code.
 */
export function stepLiteral(
  line: string,
  i: number,
  { open, whole }: Literals,
): number | null {
  const ch = line[i]!;
  const top = open.at(-1);
  if (typeof top === 'string') {
    if (ch === '\\') return i + 1;
    if (ch === top) open.pop();
    else if (whole && top === '`' && line.startsWith('${', i)) {
      open.push(0);
      return i + 1;
    }
    return i;
  }
  if (QUOTES.has(ch)) {
    open.push(ch);
    return i;
  }
  return top !== undefined && stepHole(ch, top, open) ? i : null;
}

/** Count a hole's braces; true at the `}` that closes it. */
function stepHole(ch: string, depth: number, open: Literals['open']): boolean {
  if (ch === '}' && depth === 0) return open.pop() !== undefined;
  if (ch === '{') open[open.length - 1] = depth + 1;
  if (ch === '}') open[open.length - 1] = depth - 1;
  return false;
}

/** End `line`: only a template, or a string after a final `\`, stays open. */
export function endLine(line: string, { open, whole }: Literals): void {
  if (typeof open.at(-1) !== 'string' || open.at(-1) === '`') return;
  if (!whole || !/(?:^|[^\\])(?:\\\\)*\\$/.test(line)) open.pop();
}
