/**
 * Just enough JavaScript lexing to step over comments and literals (#1180).
 *
 * Shared by the JSX masker (`jsx-text.ts`) and the string blanker
 * (`string-literals.ts`): a quote inside a comment, a template or a regex
 * literal (`/you don't/i`) must never be read as a string delimiter, and a
 * `/` or `<` means different things after a value than where an expression
 * may start. A lexer, not a parser: it decides from the previous significant
 * character, and for a `/` after a `)` from what that paren closes.
 */

const KEYWORD_BEFORE =
  /(?:^|[^\w$])(?:return|yield|default|await|case|throw|typeof|void|delete|in|of|new)$/;

/** Tokens after which an expression starts: JSX or a regex, never a comparison or division. */
const EXPRESSION_START = new Set([
  '(',
  ',',
  '=',
  ':',
  '?',
  '[',
  '{',
  ';',
  '!',
  '&',
  '|',
]);

/** Whether an expression may start after the significant character at `last`. */
export function inExpressionPosition(code: string, last: number): boolean {
  if (last < 0) return true;
  const prev = code[last]!;
  if (EXPRESSION_START.has(prev)) return true;
  if (prev === '>') return code[last - 1] === '='; // an arrow body: `() => <A/>`
  return KEYWORD_BEFORE.test(code.slice(Math.max(0, last - 9), last + 1));
}

/** What ends a `//` comment: a lone `\r` or U+2028 does too (#2127). */
const LINE_END = /[\n\r\u2028\u2029]/g;

/** If a comment starts at `i`, the index just past it. */
export function commentEnd(code: string, i: number): number | null {
  if (code[i] !== '/') return null;
  if (code[i + 1] === '/') {
    LINE_END.lastIndex = i;
    return LINE_END.exec(code)?.index ?? code.length;
  }
  if (code[i + 1] !== '*') return null;
  const close = code.indexOf('*/', i + 2);
  return close === -1 ? code.length : close + 2;
}

/**
 * If a string, template or regex literal starts at `i` (with `last` the
 * previous significant character), the index just past it.
 */
export function literalEnd(
  code: string,
  i: number,
  last: number,
): number | null {
  const ch = code[i];
  if (ch === '"' || ch === "'") return quotedEnd(code, i);
  if (ch === '`') return templateEnd(code, i);
  if (ch !== '/') return null;
  return inExpressionPosition(code, last) || followsHead(code, i)
    ? regexEnd(code, i)
    : null;
}

/** A quoted string ends at its quote, or at a newline it cannot legally cross. */
export function quotedEnd(code: string, i: number): number {
  const quote = code[i];
  for (let j = i + 1; j < code.length; j += 1) {
    if (code[j] === '\\') j += 1;
    else if (code[j] === quote) return j + 1;
    else if (code[j] === '\n') return j;
  }
  return code.length;
}

function templateEnd(code: string, i: number): number {
  for (let j = i + 1; j < code.length; j += 1) {
    if (code[j] === '\\') j += 1;
    else if (code[j] === '`') return j + 1;
    else if (code[j] === '$' && code[j + 1] === '{')
      j = interpolationEnd(code, j + 2) - 1;
  }
  return code.length;
}

/** The index just past the `}` closing a `${` whose body starts at `i`. */
function interpolationEnd(code: string, i: number): number {
  const braces = { depth: 0 };
  let last = i - 1;
  for (let j = i; j < code.length; j += 1) {
    if (/\s/.test(code[j]!)) continue;
    const skipped = commentEnd(code, j) ?? literalEnd(code, j, last);
    if (skipped !== null) j = skipped - 1;
    else if (closesInterpolation(code[j]!, braces)) return j + 1;
    last = j;
  }
  return code.length;
}

/** Track `{`/`}` nesting; true at the `}` that closes the interpolation. */
function closesInterpolation(c: string, braces: { depth: number }): boolean {
  if (c === '{') braces.depth += 1;
  if (c !== '}') return false;
  if (braces.depth === 0) return true;
  braces.depth -= 1;
  return false;
}

/** A regex literal: to the next unescaped `/` outside a class, on one line. */
function regexEnd(code: string, i: number): number | null {
  let inClass = false;
  for (let j = i + 1; j < code.length; j += 1) {
    const c = code[j];
    if (c === '\\') j += 1;
    else if (c === '\n') return null;
    else if (c === '[' || c === ']') inClass = c === '[';
    else if (c === '/' && !inClass) return j + 1;
  }
  return null;
}

/**
 * If a regex literal starts at `i`, the index just past it. For a caller with
 * no token tracking: the previous significant character is found by walking
 * back over whitespace. That lands in a comment above the regex, so the walk
 * from the top, which steps over comments, is asked as well.
 */
export function regexLiteralEnd(code: string, i: number): number | null {
  if (code[i] !== '/' || code[i + 1] === '/' || code[i + 1] === '*')
    return null;
  let p = i - 1;
  while (p >= 0 && /\s/.test(code[p]!)) p -= 1;
  return inExpressionPosition(code, p) || startsRegex(code, i) !== undefined
    ? regexEnd(code, i)
    : null;
}

type Span = [number, number];

/**
 * One pass over `code`: the closing `)` of every `(`, and the span of every
 * closed block comment. Parens in a comment or literal are not counted. An
 * unclosed paren is absent, and so is a comment left open to the end of the
 * file, which would otherwise claim everything after a misread opener.
 */
export function scanStructure(code: string): {
  parens: Map<number, number>;
  blockComments: Span[];
} {
  const parens = new Map<number, number>();
  const blockComments: Span[] = [];
  const open: number[] = [];
  let last = -1;
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i]!;
    if (/\s/.test(c)) continue;
    const comment = commentEnd(code, i);
    if (comment !== null) {
      if (code[i + 1] === '*' && code.endsWith('*/', comment))
        blockComments.push([i, comment]);
      i = comment - 1;
      continue;
    }
    const literal = literalEnd(code, i, last);
    if (literal !== null) i = literal - 1;
    else if (c === '(') open.push(i);
    else if (c === ')' && open.length > 0) parens.set(open.pop()!, i);
    last = i;
  }
  return { parens, blockComments };
}

/** The walk that finds where a regex may start. */
interface HeadWalk {
  code: string;
  /** The offset of each `/` in such a place: is it after a head? */
  starts: Map<number, boolean>;
  /** For each open `(`: is it the head of an `if`, `while`, `for` or `with`? */
  parens: boolean[];
  /** For each open `{`: the parens open outside it, and is it a `${`? */
  braces: { parens: number; interp: boolean }[];
  /** The token before, the one before that, and the offset where it ended. */
  token: string;
  prior: string;
  last: number;
  /** The token before is the `)` of such a head. */
  afterHead: boolean;
}

let memo = { code: '', starts: new Map<number, boolean>() };

/**
 * Is the `/` at `i` the start of a regex because a statement starts there,
 * after `if (...)`, `while (...)`, `for (...)` or `with (...)` (#2127)? After
 * any other `)` it divides. Which `(` a `)` closes takes a walk from the top,
 * so one walk is kept for all the questions about the same source.
 */
function followsHead(code: string, i: number): boolean {
  return startsRegex(code, i) === true;
}

/** Undefined for a division, else as `HeadWalk.starts`. */
function startsRegex(code: string, i: number): boolean | undefined {
  if (memo.code !== code) memo = { code, starts: regexStarts(code) };
  return memo.starts.get(i);
}

function regexStarts(code: string): Map<number, boolean> {
  const walk: HeadWalk = {
    code,
    starts: new Map(),
    parens: [],
    braces: [],
    token: '',
    prior: '',
    last: -1,
    afterHead: false,
  };
  let i = 0;
  while (i < code.length) {
    if (/\s/.test(code[i]!)) i += 1;
    else i = commentEnd(code, i) ?? stepToken(walk, i);
  }
  return walk.starts;
}

/** Read the token at `i`; the index just past it. */
function stepToken(walk: HeadWalk, i: number): number {
  const c = walk.code[i]!;
  const end = stepLiteral(walk, i, c) ?? wordEnd(walk.code, i);
  walk.afterHead = c === ')' && stepClose(walk);
  if (c === '(') walk.parens.push(opensHead(walk));
  if (c === '{')
    walk.braces.push({ parens: walk.parens.length, interp: false });
  walk.prior = walk.token;
  walk.token = walk.code.slice(i, Math.min(end, i + 9));
  walk.last = end - 1;
  return end;
}

/** A string, regex or run of template text; null for any other token. */
function stepLiteral(walk: HeadWalk, i: number, c: string): number | null {
  const { code } = walk;
  if (c === '"' || c === "'") return quotedEnd(code, i);
  if (c === '`' || (c === '}' && closeBrace(walk)))
    return stepText(walk, i + 1);
  if (c !== '/') return null;
  if (!walk.afterHead && !inExpressionPosition(code, walk.last)) return null;
  walk.starts.set(i, walk.afterHead);
  return regexEnd(code, i);
}

/** Template text from `i`: to just past its closing backtick or next `${`. */
function stepText(walk: HeadWalk, i: number): number {
  const { code } = walk;
  for (let j = i; j < code.length; j += 1) {
    if (code[j] === '\\') j += 1;
    else if (code[j] === '`') return j + 1;
    else if (code[j] === '$' && code[j + 1] === '{') {
      walk.braces.push({ parens: walk.parens.length, interp: true });
      return j + 2;
    }
  }
  return code.length;
}

/** Leave the innermost `{`, with any `(` left open in it. Was it a `${`? */
function closeBrace(walk: HeadWalk): boolean {
  const brace = walk.braces.pop();
  if (brace === undefined) return false;
  walk.parens.length = brace.parens;
  return brace.interp;
}

/** Leave the innermost `(`, unless a `{` opened since. Was it a head? */
function stepClose(walk: HeadWalk): boolean {
  if (walk.parens.length <= (walk.braces.at(-1)?.parens ?? 0)) return false;
  return walk.parens.pop()!;
}

/** Does the `(` after these tokens open a head? `x.if (` is a method call. */
function opensHead({ token, prior }: HeadWalk): boolean {
  if (token === 'await') return prior === 'for';
  return /^(?:if|while|for|with)$/.test(token) && !/^[.#]$/.test(prior);
}

function wordEnd(code: string, i: number): number {
  let end = i;
  while (end < code.length && /[\w$]/.test(code[end]!)) end += 1;
  return Math.max(end, i + 1);
}
