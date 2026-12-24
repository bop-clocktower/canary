// Just enough JavaScript lexing to step over comments and literals (#1188).
//
// A self-contained port of the engine's ts/src/core/js-literals.ts, used by
// the skills' JSX masker (jsx-text.mjs): a quote inside a comment, a template
// or a regex literal (`/you don't/i`) must never be read as a string
// delimiter, and a `/` or `<` means different things after a value than where
// an expression may start. A lexer, not a parser: it decides from the
// previous significant character, and for a `/` after a `)` from what that
// paren closes. Standard library only, ascii-only;
// ts/test/jsx-mask-conformance.test.ts holds it to the engine's reading.
// hideQuotesInCommentsAndRegexes (#1192) is the one skill-only addition.

const KEYWORD_BEFORE =
  /(?:^|[^\w$])(?:return|yield|default|await|case|throw|typeof|void|delete|in|of|new)$/;

/** Tokens after which an expression starts: JSX or a regex, never a comparison or division. */
const EXPRESSION_START = new Set('(,=:?[{;!&|'.split(''));

/** Whether an expression may start after the significant character at `last`. */
export function inExpressionPosition(code, last) {
  if (last < 0) return true;
  const prev = code[last];
  if (EXPRESSION_START.has(prev)) return true;
  if (prev === '>') return code[last - 1] === '='; // an arrow body: `() => <A/>`
  return KEYWORD_BEFORE.test(code.slice(Math.max(0, last - 9), last + 1));
}

/** What ends a `//` comment: a lone `\r` or U+2028 does too (#2127). */
const LINE_END = /[\n\r\u2028\u2029]/g;

/** If a comment starts at `i`, the index just past it; else null. */
export function commentEnd(code, i) {
  if (code[i] !== '/') return null;
  if (code[i + 1] === '/') {
    LINE_END.lastIndex = i;
    return LINE_END.exec(code)?.index ?? code.length;
  }
  if (code[i + 1] !== '*') return null;
  const close = code.indexOf('*/', i + 2);
  return close === -1 ? code.length : close + 2;
}

/** If a string, template or regex literal starts at `i`, the index just past it. */
export function literalEnd(code, i, last) {
  const ch = code[i];
  if (ch === '"' || ch === "'") return quotedEnd(code, i);
  if (ch === '`') return templateEnd(code, i);
  if (ch !== '/') return null;
  return inExpressionPosition(code, last) || followsHead(code, i)
    ? regexEnd(code, i)
    : null;
}

/** A quoted string ends at its quote, or at a newline it cannot legally cross. */
export function quotedEnd(code, i) {
  const quote = code[i];
  for (let j = i + 1; j < code.length; j += 1) {
    if (code[j] === '\\') j += 1;
    else if (code[j] === quote) return j + 1;
    else if (code[j] === '\n') return j;
  }
  return code.length;
}

function templateEnd(code, i) {
  for (let j = i + 1; j < code.length; j += 1) {
    if (code[j] === '\\') j += 1;
    else if (code[j] === '`') return j + 1;
    else if (code[j] === '$' && code[j + 1] === '{')
      j = interpolationEnd(code, j + 2) - 1;
  }
  return code.length;
}

/** The index just past the `}` closing a `${` whose body starts at `i`. */
function interpolationEnd(code, i) {
  let depth = 0;
  let last = i - 1;
  for (let j = i; j < code.length; j += 1) {
    if (/\s/.test(code[j])) continue;
    const skipped = commentEnd(code, j) ?? literalEnd(code, j, last);
    if (skipped !== null) {
      j = skipped - 1;
    } else if (code[j] === '}') {
      if (depth === 0) return j + 1;
      depth -= 1;
    } else if (code[j] === '{') {
      depth += 1;
    }
    last = j;
  }
  return code.length;
}

/**
 * What a quote inside a comment or regex literal becomes (#1192). Neither a
 * quote nor whitespace nor a word character, so it reads like the quote it
 * replaces to every rule regex, but can never open a string.
 */
export const QUOTE_STAND_IN = '\u0001';

const QUOTES = new Set(['"', "'", '`']);

/**
 * `code` with every quote inside a comment or a regex literal replaced by
 * QUOTE_STAND_IN (#1192). Same length, same line breaks, nothing else touched.
 * Skill-only: the engine's string blanker skips comments and regexes in its
 * own walk, but the skills' per-line reader cannot see a comment opened on an
 * earlier line, so it reads lines from this twin instead.
 */
export function hideQuotesInCommentsAndRegexes(code) {
  const out = code.split('');
  let last = -1;
  for (let i = 0; i < code.length; i += 1) {
    if (/\s/.test(code[i])) continue;
    const comment = commentEnd(code, i);
    const end = comment ?? literalEnd(code, i, last);
    if (end === null) {
      last = i;
      continue;
    }
    // Strings and templates keep their quotes; a comment is not a token, so
    // it leaves `last` alone for the regex-or-division decision after it.
    if (comment !== null || code[i] === '/') standIn(out, i, end);
    if (comment === null) last = end - 1;
    i = end - 1;
  }
  return out.join('');
}

function standIn(out, from, to) {
  for (let j = from; j < to; j += 1) {
    if (QUOTES.has(out[j])) out[j] = QUOTE_STAND_IN;
  }
}

/**
 * The 0-based lines that START inside a template literal (#1389). Text there is
 * data, such as a child process's script, however much it looks like code.
 * Skill-only, for the same reason as the masker above.
 */
export function linesInsideTemplates(code) {
  const inside = new Set();
  let last = -1;
  let line = 0;
  for (let i = 0; i < code.length; i += 1) {
    if (code[i] === '\n') line += 1;
    if (/\s/.test(code[i])) continue;
    const comment = commentEnd(code, i);
    const end = comment ?? literalEnd(code, i, last);
    if (end !== null) {
      const breaks = code.slice(i, end).split('\n').length - 1;
      for (let n = 1; code[i] === '`' && n <= breaks; n += 1)
        inside.add(line + n);
      line += breaks;
      i = end - 1;
    }
    if (comment === null) last = i;
  }
  return inside;
}

/** Where a regex read from each offset of one stretch of a line would end. */
let ends = { code: '', from: 0, to: -1, at: new Int32Array(0) };

/**
 * A regex literal: to the next unescaped `/` outside a class, on one line.
 *
 * A line can hold many a `/` that opens no regex, and reading on from each is
 * quadratic (#2117). So one pass, right to left, works out the end for every
 * offset, and the rest of the line looks its answers up.
 */
function regexEnd(code, i) {
  if (i < ends.from || i >= ends.to || ends.code !== code)
    ends = regexEnds(code, i);
  // The same text read from the file again: keep this copy, or every later
  // question compares the two in full.
  ends.code = code;
  return ends.at[i + 1 - ends.from] || null;
}

function regexEnds(code, from) {
  const eol = code.indexOf('\n', from);
  const to = eol === -1 ? code.length : eol;
  // The end seen from each offset, outside a `[...]` class and in one; 0 for
  // none. Two spare places, for what an escape at the end of the line skips.
  const at = new Int32Array(to - from + 2);
  const inClass = new Int32Array(to - from + 2);
  for (let k = to - from - 1; k >= 0; k -= 1) {
    const c = code[from + k];
    const next = c === '\\' ? k + 2 : k + 1;
    at[k] = c === '[' ? inClass[next] : at[next];
    inClass[k] = c === ']' ? at[next] : inClass[next];
    if (c === '/') at[k] = from + k + 1;
  }
  return { code, from, to, at };
}

let memo = { code: '', starts: new Set() };

/**
 * Is the `/` at `i` the start of a regex because a statement starts there,
 * after `if (...)`, `while (...)`, `for (...)` or `with (...)` (#2127)? After
 * any other `)` it divides. Which `(` a `)` closes takes a walk from the top,
 * so one walk is kept for all the questions about the same source.
 */
function followsHead(code, i) {
  if (memo.code !== code) memo = { code, starts: regexStarts(code) };
  memo.code = code; // as in regexEnd
  return memo.starts.has(i);
}

function regexStarts(code) {
  // `starts`: the regex offsets. `parens`: for each open `(`, is it a head?
  // `braces`: for each open `{`, the parens open outside it, and is it a `${`?
  // `token`, `prior`, `last`: the token before, the one before it, its end.
  const walk = {
    code,
    starts: new Set(),
    parens: [],
    braces: [],
    token: '',
    prior: '',
    last: -1,
    afterHead: false,
  };
  let i = 0;
  while (i < code.length) {
    if (/\s/.test(code[i])) i += 1;
    else i = commentEnd(code, i) ?? stepToken(walk, i);
  }
  return walk.starts;
}

/** Read the token at `i`; the index just past it. */
function stepToken(walk, i) {
  const c = walk.code[i];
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
function stepLiteral(walk, i, c) {
  const { code } = walk;
  if (c === '"' || c === "'") return quotedEnd(code, i);
  if (c === '`' || (c === '}' && closeBrace(walk)))
    return stepText(walk, i + 1);
  if (c !== '/') return null;
  if (!walk.afterHead && !inExpressionPosition(code, walk.last)) return null;
  if (walk.afterHead) walk.starts.add(i);
  return regexEnd(code, i);
}

/** Template text from `i`: to just past its closing backtick or next `${`. */
function stepText(walk, i) {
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
function closeBrace(walk) {
  const brace = walk.braces.pop();
  if (brace === undefined) return false;
  walk.parens.length = brace.parens;
  return brace.interp;
}

/** Leave the innermost `(`, unless a `{` opened since. Was it a head? */
function stepClose(walk) {
  if (walk.parens.length <= (walk.braces.at(-1)?.parens ?? 0)) return false;
  return walk.parens.pop();
}

/** Does the `(` after these tokens open a head? `x.if (` is a method call. */
function opensHead({ token, prior }) {
  if (token === 'await') return prior === 'for';
  return /^(?:if|while|for|with)$/.test(token) && !/^[.#]$/.test(prior);
}

function wordEnd(code, i) {
  let end = i;
  while (end < code.length && /[\w$]/.test(code[end])) end += 1;
  return Math.max(end, i + 1);
}
