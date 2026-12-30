/**
 * #1314: lcov records a multi-line statement on ONE line, so a ternary arm or
 * chain link has no `DA:` record yet runs. One linear pass groups lines into
 * statements; an unrecorded line takes its statement's first recorded line,
 * and a statement recorded nowhere is the instrumenter's non-executable. What
 * cannot be judged fails CLOSED: a wrong "executable" is one noisy finding.
 */

import {
  afterCode,
  endLine,
  skipRegex,
  startsRegex,
  stepLiteral,
  type Literals,
} from './comments.js';
import { readByLanguage } from './language.js';
import {
  expandRanges,
  matchFile,
  readSource,
  type ChangedUnit,
  type FileCoverage,
  type LineHits,
  type ReportIndex,
} from '../types.js';
import {
  START,
  endBodies,
  enterLate,
  newCtx,
  place,
  stepArrow,
  stepArrowLiteral,
  type Ctx,
  type LineMap,
  type Scored,
} from './owner.js';

/** Sources larger than this are not scanned; the caller fails closed. */
const MAX_SOURCE_CHARS = 2_000_000;

/** A line ending in one of these hands its statement on to the next line. */
const TRAILING_OP =
  /(?:[=+\-*/%&|^?:,.<>!~\\]|\b(?:return|await|yield|new|typeof|in|of|instanceof|throw))$/;
/** A line starting with one of these continues the previous line's statement. */
const LEADING_OP =
  /^(?:[.?:+\-*/%&|^=<>]|\?\?|&&|\|\||(?:as|in|instanceof|satisfies)\b)/;
/** The token before a `{` that makes it an object literal, not a block. */
const EXPR_BEFORE_BRACE = /(?:[=([,:?!&|+]|\breturn|\byield|\bawait)$/;

/** An open bracket; `{` is split into object-literal (`expr`) vs block. */
type Frame = '(' | '[' | 'expr' | 'block';

interface Pass extends Literals, Scored {
  frames: Frame[];
  ctx: Ctx;
  before: string;
  lost: boolean; // unbalanced brackets: the grouping is not trusted
}

/** Consume one line of comment-free code, updating nesting and statement end. */
function scanLine(code: string, p: Pass): void {
  for (let i = 0; i < code.length && !p.lost; i++) {
    const ch = code[i]!;
    const at = { block: p.ctx, depth: p.frames.length, record: p.record };
    const literal = stepLiteral(code, i, p);
    if (literal !== null) {
      stepArrowLiteral(p, at);
      i = literal;
    } else if (startsRegex(ch, p.before)) {
      stepArrowLiteral(p, at);
      i = skipRegex(code, i);
    } else {
      stepArrow(code, i, p, at);
      stepCode(ch, p);
      p.before = afterCode(p.before, ch);
    }
  }
  endLine(code, p);
}

/** Track one code character's effect on nesting and statement end. */
function stepCode(ch: string, p: Pass): void {
  if (ch === '(' || ch === '[') open(ch, p);
  else if (ch === '{') {
    open(EXPR_BEFORE_BRACE.test(p.before) ? 'expr' : 'block', p);
  } else if (ch === ')' || ch === ']' || ch === '}') close(ch, p);
  else if (ch === ';' && p.ctx.exprDepth === 0) p.ctx.ended = true;
}

function open(frame: Frame, p: Pass): void {
  p.frames.push(frame);
  if (frame === 'block') p.ctx = newCtx(p.ctx);
  else p.ctx.exprDepth++;
}

/** The opener each closer pairs with; both kinds of brace frame read as `{`. */
const OPENER: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const opener = (f: Frame): string => (f === '(' || f === '[' ? f : '{');

/** Pop one frame; a block closed at statement level ends that statement. */
function close(ch: string, p: Pass): void {
  const frame = p.frames.pop();
  if (frame === undefined || OPENER[ch] !== opener(frame)) {
    p.lost = true;
  } else if (frame !== 'block') {
    p.ctx.exprDepth--;
  } else {
    p.ctx.live = false;
    p.ctx = p.ctx.parent!;
    if (p.ctx.exprDepth === 0) p.ctx.ended = true;
  }
}

/** True if a line starting in `ctx` continues that context's open statement. */
function continues(ctx: Ctx, p: Pass, prev: string, line: string): boolean {
  if (ctx.ended) return false;
  if (p.open.length > 0 || ctx.exprDepth > 0) return true;
  return TRAILING_OP.test(prev) || LEADING_OP.test(line);
}

/**
 * True if `line` ended a statement and opened another that may go on below:
 * `a = 1; b = f(`. Its lines were hidden, because the `;` still counted as the
 * end. A `case 1:` after a `;` opens nothing.
 */
function runsOn(ctx: Ctx, p: Pass, line: string): boolean {
  if (!ctx.ended) return false;
  return p.open.length > 0 || ctx.exprDepth > 0 || !/[;}:]$/.test(line);
}

/**
 * One forward pass: every non-blank line mapped to its statement's owner, or
 * to the nearest record above when the lexer is lost.
 */
function groupStatements(
  code: string[],
  measured: ReadonlySet<number>,
  whole: boolean,
): LineMap {
  const p: Pass = {
    frames: [],
    ctx: newCtx(null),
    before: '',
    open: [],
    whole,
    lost: false,
    record: null,
    body: null,
    scored: null,
    seen: false,
    started: null,
    arrow: null,
  };
  const map: LineMap = new Map();
  let prev = '';
  for (let ln = 1; ln < code.length && !p.lost; ln++) {
    const line = code[ln]!.trim();
    if (line === '') continue;
    const start = p.ctx;
    if (!continues(start, p, prev, line)) {
      Object.assign(start, START, { pending: [] });
      endBodies(p, p.frames.length);
    }
    enterLate(start);
    p.record = measured.has(ln) ? ln : null;
    p.scored = p.body;
    p.seen = false;
    scanLine(code[ln]!, p);
    // A line closing its own block (`})`, `} else {`) joins the enclosing one.
    let ctx = start;
    while (!ctx.live) ctx = ctx.parent!;
    place(ln, ctx, p, map);
    if (runsOn(ctx, p, line)) {
      ctx.ended = false;
      ctx.late = true;
      ctx.opener = p.record;
    }
    prev = line;
  }
  const lost = p.lost || p.frames.length + p.open.length > 0;
  return lost ? nearestRecordAbove(code, measured) : map;
}

/**
 * Lost lexer: every non-blank line is code, scored by the nearest record above.
 * A line with no record above it (imports, a signature before the first `DA:`)
 * gets none: there is no statement to inherit from, so it stays non-coverable,
 * as a statement recorded nowhere does in a trusted pass (#1408).
 */
function nearestRecordAbove(
  code: string[],
  measured: ReadonlySet<number>,
): LineMap {
  const map: LineMap = new Map();
  let last: number | null = null;
  for (let ln = 1; ln < code.length; ln++) {
    if (measured.has(ln)) last = ln;
    if (last !== null && code[ln]!.trim() !== '') map.set(ln, last);
  }
  return map;
}

/**
 * Changed line -> the line whose hits decide it; `null`: cannot judge at all.
 * `path` names the language the source is read as (see `readByLanguage`).
 */
export function attributeLines(
  added: number[],
  measured: ReadonlySet<number>,
  source: string | null,
  path: string,
): Map<number, number> | null {
  if (source === null || source.length > MAX_SOURCE_CHARS) return null;
  const { code, loose, unsupported } = readByLanguage(source, path);
  if (added.some((ln) => ln >= code[0]!.lines.length)) return null;
  const maps = code.map((c) => groupStatements(c.lines, measured, c.whole));
  const nearest = nearestRecordAbove(loose, measured);
  if (unsupported) maps.unshift(nearest);
  else maps.push(nearest);
  const out = new Map<number, number>();
  for (const ln of added) {
    // A recorded line always scores itself, whatever the grouping says.
    const map = maps.find((m) => m.has(ln));
    if (measured.has(ln)) out.set(ln, ln);
    else if (map) out.set(ln, map.get(ln)!);
  }
  return out;
}

/** `index` (copied) with continuation lines folded in; unjudgeable: unmeasured. */
export function withContinuations(
  units: ChangedUnit[],
  index: ReportIndex,
  repoRoot: string,
): ReportIndex {
  const out: ReportIndex = Object.assign(Object.create(null), index);
  for (const unit of units) {
    const file = matchFile(unit.path, out);
    const key = Object.keys(out).find((k) => out[k] === file);
    if (!file?.coverable || key === undefined) continue;
    const source = readSource(repoRoot, unit.path);
    const added = expandRanges(unit.added_ranges);
    out[key] = fold(
      file,
      attributeLines(added, file.coverable, source, unit.path),
    );
  }
  return out;
}

/** `file` with `at`'s lines folded in; `null` coverable fails closed. */
function fold(file: FileCoverage, at: LineMap | null): FileCoverage {
  const hits: LineHits = Object.assign(Object.create(null), file.hits);
  for (const [ln, m] of at ?? []) hits[ln] = file.hits[m] ?? 0;
  const coverable = at && new Set([...file.coverable!, ...at.keys()]);
  return { ...file, hits, coverable };
}
