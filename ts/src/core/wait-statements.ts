/**
 * Which sleeps and waits `canary heal-test --pattern` may replace (#2121).
 *
 * The healer swaps one line for a comment. That is safe only when the call is a
 * whole statement on that line: a `)` in a comment is not the end of the call,
 * and `if (slow)` above it would adopt the next statement. Everything here reads
 * the source with strings, comments and regex literals blanked, so a bracket
 * that is left is code. When in doubt the wait stays, and the healer names it.
 */

import { blankNonCode } from './string-literals.js';

interface Wait {
  name: string;
  line: number;
  spansLines: boolean;
}

const PYTHON = /\.py$/;
const JAVASCRIPT = /\.[cm]?[jt]sx?$/i;

/** The sleep/wait calls in `code`, outside strings and comments. */
export function findWaits(code: string, path: string): Wait[] {
  const only = blankNonCode(code, { python: PYTHON.test(path), path });
  const token = /(?<![\w$.])(time\.sleep|page\.waitForTimeout)\s*\(|[\n()]/g;
  const waits: Wait[] = [];
  const open: (Wait | null)[] = [];
  let line = 1;
  // One pass that carries the line number, so many waits stay linear.
  for (const m of only.matchAll(token)) {
    if (m[1] !== undefined) {
      // Until its `)` turns up on the same line, a call spans lines.
      const wait = { name: m[1], line, spansLines: true };
      waits.push(wait);
      open.push(wait);
    } else if (m[0] === '(') open.push(null);
    else if (m[0] === ')') {
      const wait = open.pop();
      if (wait) wait.spansLines = wait.line !== line;
    }
    line += m[0].split('\n').length - 1;
  }
  return waits;
}

/** How to replace one wait. */
export interface Removal {
  /** The file's comment marker; absent when the extension names no language. */
  marker?: string;
  /** Python: nothing else is left in the block, which may not be empty. */
  emptiesBlock?: boolean;
}

/** A wait that is alone on its line and closes there, once blanked. */
const WHOLE_CALL =
  /^\s*(?:await\s+)?(?:time\.sleep|page\.waitForTimeout)\s*\([^()]*\)\s*;?\s*$/;

/**
 * A lookup for `code`: may the match at `[at, at + length)` be replaced, and
 * with what? Ask in source order. A wait already replaced no longer counts as
 * code, so the last sleep of a sleeps-only block is seen to be the last.
 */
export function removableWaits(
  code: string,
  path: string,
): (at: number, length: number) => Removal | null {
  const python = PYTHON.test(path);
  const only = blankNonCode(code, { python, path });
  /** Where the last replaced wait ends, and the last code before that wait. */
  let from = 0;
  let last = -1;
  return (at, length) => {
    const end = at + length;
    const call = only.slice(at, end);
    if (!WHOLE_CALL.test(call)) return null;
    const before = lastCode(only, from, at) ?? last;
    const site = { only, before, at, end, closed: call.includes(';') };
    const removal = judge(site, python, path);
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
}

function judge(site: Site, python: boolean, path: string): Removal | null {
  if (python) return pythonRemoval(site);
  // Another extension (a `.txt` sample) names no language to judge by.
  if (!JAVASCRIPT.test(path)) return {};
  return isJsStatement(site) ? { marker: '//' } : null;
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
  /(?<![\w$.])(?:else|do|await|typeof|void|delete|new|in|instanceof)$/;
/** What, on the line below, would join the statement above it. */
const JS_JOINS = /^(?:\+(?!\+)|-(?!-)|[([{`.,?:*/%&|<>=^])/;

/**
 * Is the call a statement of its own that can go? Something must end the
 * statement above, and removing the call must not join that one to the next.
 */
function isJsStatement({ only, before, end, closed }: Site): boolean {
  const above = before < 0 ? ';' : only[before]!;
  const line = only.slice(only.lastIndexOf('\n', before) + 1, before + 1);
  const joins = JS_JOINS.test(nextCode(only, end, 2));
  if (!closed && joins) return false;
  if (above === ';') return true;
  if (above === '{') return only[before - 1] !== '$'; // not a `${`
  if (above === ':') return /^\s*(?:case\b.*|default\s*):$/.test(line);
  if (joins) return false;
  if (above === ')') return !closesControlHeader(only, before);
  // No semicolon above: the line break ends that statement after an operand,
  // not after an operator or a keyword. A regex literal's `/` reads as an
  // operator, so a wait below one is named rather than guessed at.
  return /(?:[\w$\]}'"`]|\+\+|--)$/.test(line) && !JS_KEYWORD_BEFORE.test(line);
}

/** Does the `)` at `close` end an `if (...)`, whose body would be the call? */
function closesControlHeader(only: string, close: number): boolean {
  let depth = 0;
  let i = close;
  for (; i >= 0; i -= 1) {
    if (only[i] === ')') depth += 1;
    else if (only[i] === '(' && (depth -= 1) === 0) break;
  }
  const head = only.slice(Math.max(0, i - 20), Math.max(0, i));
  return /(?<![\w$.])(?:if|while|with|for(?:\s+await)?)\s*$/.test(head);
}
