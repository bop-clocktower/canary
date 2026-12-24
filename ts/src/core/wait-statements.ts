/**
 * Which sleeps and waits `canary heal-test --pattern` may replace (#2121).
 *
 * The healer swaps one line for a comment. That is safe only when the call is a
 * whole statement on that line: a `)` in a comment is not the end of the call,
 * and `if (slow)` above it would adopt the next statement. Everything here reads
 * the source with strings, comments and regex literals blanked, so a bracket
 * that is left is code. When in doubt the wait stays, and the healer names it.
 * The blanking is a lexer's guess, so a wait it hides is named as well.
 */

import { blankNonCode, type BlankOptions } from './string-literals.js';

interface Wait {
  name: string;
  line: number;
  spansLines: boolean;
  /** The lexer read it as text, which it can get wrong. */
  hidden?: boolean;
}

const PYTHON = /\.pyw?$/i;
/** A `.vue`/`.svelte` test helper is judged by the rules of its script. */
const JAVASCRIPT = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;
/** Plain `.js` may hold JSX too, whose text is not code. */
const MAY_HOLD_JSX = /\.(?:[cm]?js|[jt]sx)$/i;

export const isPython = (path: string): boolean => PYTHON.test(path);

function blankOptions(path: string): BlankOptions {
  return { python: isPython(path), jsx: MAY_HOLD_JSX.test(path) };
}

/** The spellings of a Playwright wait that can be replaced (#2127). */
export const PAGE_WAIT = String.raw`(?:this\.)?page[ \t]*\??\.[ \t]*waitForTimeout`;

/** Those to name: also on any other object's `page`, over lines or with `!`. */
const WAIT = String.raw`(?<![\w$])((?<!\.)time\.sleep|page(?:\s*!)?\s*\??\.\s*waitForTimeout)\s*\(`;

/** The callee as one word, however it was spread out. */
const nameOf = (m: RegExpMatchArray): string => m[1]!.replace(/\s+/g, '');

/** Every sleep/wait call in `code`, by line, but those surely in a comment. */
export function findWaits(code: string, path: string): Wait[] {
  const only = blankNonCode(code, blankOptions(path));
  const token = new RegExp(`${WAIT}|[\\n()]`, 'g');
  const seen = new Set<number>();
  const waits: Wait[] = [];
  const open: (Wait | null)[] = [];
  let line = 1;
  // One pass that carries the line number, so many waits stay linear.
  for (const m of only.matchAll(token)) {
    if (m[1] !== undefined) {
      // Until its `)` turns up on the same line, a call spans lines.
      const wait = { name: nameOf(m), line, spansLines: true };
      waits.push(wait);
      seen.add(m.index);
      open.push(wait);
    } else if (m[0] === '(') open.push(null);
    else if (m[0] === ')') {
      const wait = open.pop();
      if (wait) wait.spansLines = wait.line !== line;
    }
    line += m[0].split('\n').length - 1;
  }
  const hidden = hiddenWaits(code, path, seen);
  return [...waits, ...hidden].sort((a, b) => a.line - b.line);
}

/** The waits in the raw source that blanking hid, unless provably text. */
function hiddenWaits(code: string, path: string, seen: Set<number>): Wait[] {
  const waits: Wait[] = [];
  let line = 1;
  let from = 0;
  let start = 0; // of the line
  for (const m of code.matchAll(new RegExp(WAIT, 'g'))) {
    const gap = code.slice(from, m.index);
    line += gap.split('\n').length - 1;
    if (gap.includes('\n')) start = from + gap.lastIndexOf('\n') + 1;
    from = m.index;
    // Far along a (minified) line nothing is sure, which keeps this linear.
    const sure =
      from - start < 999 && surelyText(code.slice(start, from), isPython(path));
    if (!seen.has(from) && !sure)
      waits.push({ name: nameOf(m), line, spansLines: false, hidden: true });
  }
  return waits;
}

/**
 * Is a wait after `before`, the start of its line, certainly not code? It is
 * straight after a quote, which no call can be, or after a comment marker with
 * nothing on the line that could have put the marker itself in a string, or
 * have ended a comment or string opened above.
 */
function surelyText(before: string, python: boolean): boolean {
  if (/['"`]$/.test(before)) return true;
  if (python) return /^[^'"#]*#(?!.*(?:'''|"""))/.test(before);
  return /^(?:[^'"`/<]*\/\/|\s*\*(?!\/))(?!.*(?:\*\/|`))/.test(before);
}

/** How to replace one wait. */
export interface Removal {
  /** The file's comment marker; absent when the extension names no language. */
  marker?: string;
  /** Python: nothing else is left in the block, which may not be empty. */
  emptiesBlock?: boolean;
}

/** A wait that is alone on its line and closes there, once blanked. */
const WHOLE_CALL = new RegExp(
  String.raw`^\s*(?:await\s+)?(?:time\.sleep|${PAGE_WAIT})\s*\([^()]*\)\s*;?\s*$`,
);

/**
 * A lookup for `code`: may the match at `[at, at + length)` be replaced, and
 * with what? Ask in source order. A wait already replaced no longer counts as
 * code, so the last sleep of a sleeps-only block is seen to be the last.
 */
export function removableWaits(
  code: string,
  path: string,
): (at: number, length: number) => Removal | null {
  const only = blankNonCode(code, blankOptions(path));
  const nest: Nesting = { at: 0, open: [], opens: new Map(), tails: new Map() };
  /** Where the last replaced wait ends, and the last code before that wait. */
  let from = 0;
  let last = -1;
  // Blanking leaves no comment marker, unless the lexer met something it could
  // not end and gave up: from there on a bracket may be text.
  const lost = only.search(isPython(path) ? /#/ : /\/[/*]/);
  return (at, length) => {
    const end = at + length;
    const call = only.slice(at, end);
    if (!WHOLE_CALL.test(call) || (lost >= 0 && lost < end)) return null;
    const before = lastCode(only, from, at) ?? last;
    readBrackets(nest, only, at);
    const closed = call.includes(';');
    const removal = judge({ only, before, at, end, closed, nest }, path);
    if (removal !== null) [from, last] = [end, before];
    return removal;
  };
}

interface Site {
  only: string;
  /** Offset of the code character before the call, or -1. */
  before: number;
  at: number;
  end: number;
  /** The call ends in its own `;`. */
  closed: boolean;
  nest: Nesting;
}

/** The brackets read so far, up to `at`. */
interface Nesting {
  at: number;
  /** The offsets of those still open. */
  open: number[];
  /** The opener of each closed one. */
  opens: Map<number, number>;
  /** The last code before an offset asked about. */
  tails: Map<number, number>;
}

/**
 * Read on to `to`. One that closes nothing is ignored, so doubt stays open: a
 * blanked Python f-string can keep the `{` of a field and lose its `}`.
 */
function readBrackets(n: Nesting, only: string, to: number): void {
  for (; n.at < to; n.at += 1) {
    const c = only[n.at]!;
    if ('([{'.includes(c)) n.open.push(n.at);
    const pair = ')]}'.indexOf(c);
    if (pair < 0 || only[n.open.at(-1) ?? -1] !== '([{'[pair]) continue;
    n.opens.set(n.at, n.open.pop()!);
  }
}

function judge(site: Site, path: string): Removal | null {
  // Another extension (a `.txt` sample) names no language to judge by.
  if (!isPython(path) && !JAVASCRIPT.test(path)) return {};
  // Inside parentheses or an array it is a value, not a statement.
  if ('(['.includes(site.only[site.nest.open.at(-1) ?? -1] ?? '{')) return null;
  if (isPython(path)) return pythonRemoval(site);
  return isJsStatement(site, MAY_HOLD_JSX.test(path)) ? { marker: '//' } : null;
}

function lastCode(only: string, from: number, to: number): number | null {
  for (let i = to - 1; i >= from; i -= 1) if (/\S/.test(only[i]!)) return i;
  return null;
}

/** The code after the call, from its first character; at most `n` long. */
function nextCode(only: string, end: number, n: number): string {
  let i = end;
  while (i < only.length && /\s/.test(only[i]!)) i += 1;
  return only.slice(i, i + n);
}

/** Tokens that carry an expression on: the line above or below is not done. */
const PY_CONTINUES =
  /[([{,=+\-*/%&|^<>~@.\\]$|(?<![\w.])(?:or|and|not|in|is|if|else|await)$/;

function pythonRemoval({ only, before, at, end }: Site): Removal | null {
  if (PY_CONTINUES.test(only.slice(Math.max(0, before - 9), before + 1)))
    return null;
  // A closing bracket or an operator below: the call sits inside an expression.
  if (/^[)\]},.+\-*/%&|^<>=]/.test(nextCode(only, end, 1))) return null;
  const indent = /^[ \t]*/.exec(only.slice(at, end))![0];
  const emptiesBlock =
    only[before] === ':' && indentAfter(only, end) !== indent;
  return { marker: '#', emptiesBlock };
}

/** The indentation of the next line holding code, or `null` at end of file. */
function indentAfter(only: string, end: number): string | null {
  let i = end;
  while (i < only.length && /\s/.test(only[i]!)) i += 1;
  if (i === only.length) return null;
  return only.slice(only.lastIndexOf('\n', i) + 1, i);
}

const JS_KEYWORD_BEFORE =
  /(?<![\w$.])(?:else|do|default|await|typeof|void|delete|new|in|instanceof)$/;
/** What, on the line below, would join the statement above it. */
const JS_JOINS = /^(?:\+(?!\+)|-(?!-)|[([{`.,?:*/%&|<>=^])/;

/**
 * Is the call a statement of its own that can go? Something must end the
 * statement above, and removing the call must not join that one to the next.
 */
function isJsStatement(site: Site, jsx: boolean): boolean {
  const { only, before, end, closed, nest } = site;
  const above = before < 0 ? ';' : only[before]!;
  const line = only.slice(only.lastIndexOf('\n', before) + 1, before + 1);
  const joins = JS_JOINS.test(nextCode(only, end, 2));
  if (!closed && joins) return false;
  if (above === ';') return true;
  if (above === '{') return !opensExpression(site, jsx);
  if (above === ':') return endsCaseClause(site, line);
  if (joins) return false;
  if (above === ')') return !closesControlHeader(site, nest.opens.get(before));
  return endsOperand(line);
}

/**
 * No semicolon above: the line break ends that statement after an operand, not
 * after an operator or a keyword. A regex literal's `/` reads as an operator,
 * so a wait below one is named rather than guessed at.
 */
function endsOperand(line: string): boolean {
  return /(?:[\w$\]}'"`]|\+\+|--)$/.test(line) && !JS_KEYWORD_BEFORE.test(line);
}

/** Does the `{` above open a value: `${`, or JSX's `b={` and `<A>{`? */
function opensExpression(site: Site, jsx: boolean): boolean {
  const { only, before, end, closed } = site;
  if (only[before - 1] === '$') return true;
  const head = tail(site, before);
  if (head.endsWith('=')) return true;
  // A lone call in braces: in JSX a child, unless something opened a block.
  if (!jsx || closed || nextCode(only, end, 1) !== '}') return false;
  return !/(?:[){;]|=>|(?<![\w$.])(?:else|try|finally|do))$/.test(head);
}

/** Is `line` a `case x:` or `default:` of a switch, not a key or a `?:`? */
function endsCaseClause(site: Site, line: string): boolean {
  if (!/^\s*(?:case\b[^:]*|default\s*):$/.test(line)) return false;
  return tail(site, site.nest.open.at(-1) ?? 0).endsWith(')'); // `switch (x) {`
}

/** The last code before `at`, however much blanked text lies between. */
function tail({ only, nest }: Site, at: number): string {
  // Kept, since a run of waits can ask about the same long gap each time.
  const last = nest.tails.get(at) ?? lastCode(only, 0, at) ?? -1;
  nest.tails.set(at, last);
  return only.slice(Math.max(0, last - 9), last + 1);
}

/** Does the `(` at `open` follow an `if`, whose body would be the call? */
function closesControlHeader(site: Site, open: number | undefined): boolean {
  if (open === undefined) return true; // unmatched: in doubt, it does
  // `await (` starts no statement but a `for await`'s, or stands on its own.
  return /(?<![\w$.])(?:if|while|with|for|await)$/.test(tail(site, open));
}
