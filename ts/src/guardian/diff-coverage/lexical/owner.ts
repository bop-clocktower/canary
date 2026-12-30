/**
 * The line whose record scores each line: the first one of its statement, or
 * that of the arrow function body it is in. Coverage records such a body on the
 * line it starts on, apart from the statement around it: the body may never have
 * run while the call it is passed to did (#2130). A `{` body is not one of
 * these, as its statements have records of their own.
 */

/** The body of one arrow function. */
interface Body {
  parent: Body | null;
  /** The block (any identity) and the bracket depth the arrow is written at. */
  block: object;
  depth: number;
  /** The recorded line that scores it: its first, or the body's around it. */
  owner: number | null;
  /** Conditionals open in it: their `:` does not end it. */
  asks: number;
  ended: boolean;
}

interface Arrows {
  /** The innermost open body, and the one the current line is scored by. */
  body: Body | null;
  scored: Body | null;
  /** The current line has code before the character being read. */
  seen: boolean;
  /** The last recorded line a body started on. */
  started: number | null;
  /** Bracket depth of an arrow whose body has not started yet. */
  arrow: number | null;
}

/** Where the scanner stands: the block, the open brackets, a line if recorded. */
interface Place {
  block: object;
  depth: number;
  record: number | null;
}

/** End every body written at bracket depth `depth` or deeper. */
export function endBodies(a: Arrows, depth: number): void {
  while (a.body && a.body.depth >= depth) endBody(a);
}

function endBody(a: Arrows): void {
  a.body!.ended = true;
  a.body = a.body!.parent;
}

/** Start the body of a pending arrow at code `ch`, unless it is a block. */
function startBody(ch: string, a: Arrows, at: Place): void {
  if (a.arrow === null) return;
  // Records skip the brackets around a body: `=> (` starts on a later line. A
  // record on a line that starts with one is for a body like `(a as B).c`.
  if (ch === '(' && (a.seen || at.record === null)) return;
  if (ch !== '{' || at.depth > a.arrow) openBody(a.arrow, a, at);
  a.arrow = null;
}

function openBody(depth: number, a: Arrows, at: Place): void {
  const { body: parent } = a;
  const { block, record } = at;
  if (record !== null) a.started = record;
  const outer = parent?.block === block ? parent.owner : null;
  const owner = record ?? outer;
  a.body = { parent, block, depth, owner, asks: 0, ended: false };
}

/** A `:` ends the bodies in the first arm of the conditional it belongs to. */
function endArm(a: Arrows, depth: number): void {
  while (a.body?.depth === depth && a.body.asks === 0) endBody(a);
  if (a.body?.depth === depth) a.body.asks--;
}

/** Follow the conditionals: `::`, `??` and `?.` are none. */
function stepArm(code: string, i: number, a: Arrows, depth: number): void {
  const around = code.slice(Math.max(0, i - 1), i + 2);
  if (code[i] === ':') {
    if (!around.includes('::')) endArm(a, depth);
  } else if (code[i] === '?' && !/\?[?.]/.test(around)) {
    if (a.body?.depth === depth) a.body.asks++;
  }
}

/** Follow the code character at `code[i]`, before its bracket is counted. */
export function stepArrow(code: string, i: number, a: Arrows, at: Place): void {
  const ch = code[i]!;
  if (/\s/.test(ch)) return;
  startBody(ch, a, at);
  const ends = /[)\]},;]/.test(ch);
  if (ends) endBodies(a, at.depth);
  else stepArm(code, i, a, at.depth);
  if (ch === '>' && code[i - 1] === '=') a.arrow = at.depth;
  if (!a.seen || !ends) stepText(a);
  a.seen = true;
}

/** Code after the end of the line's body: the line is scored by the next. */
function stepText(a: Arrows): void {
  if (a.scored?.ended) a.scored = a.body;
}

/** A string, template or regex: it can start a body, and holds no code. */
export function stepArrowLiteral(a: Arrows, at: Place): void {
  startBody('"', a, at);
  stepText(a);
  a.seen = true;
}

/** The recorded line of the body the scanned line is in, within `block`. */
function bodyOwner(a: Arrows, block: object): number | null {
  let body = a.scored;
  while (body?.ended && body.block !== block) body = body.parent;
  return body?.block === block ? body.owner : null;
}

/** The root or one block's inside; `owner`: current statement's first record. */
export interface Ctx {
  parent: Ctx | null;
  live: boolean;
  exprDepth: number;
  ended: boolean;
  owner: number | null;
  pending: number[];
  /** `runsOn` found a statement, and no line has started in it yet. */
  late: boolean;
  /** Such a statement still waits for a record below its opening line. */
  waits: boolean;
  /** The record that statement was opened on, if any. */
  opener: number | null;
}

export type LineMap = Map<number, number>;

/** What scoring a line needs of the scan. */
export interface Scored extends Arrows {
  /** The current line, if it has a record. */
  record: number | null;
}

/** What a context forgets when a new statement starts in it. */
export const START = {
  ended: false,
  owner: null,
  late: false,
  waits: false,
  opener: null,
};
const FRESH = { ...START, live: true, exprDepth: 0 };
export const newCtx = (parent: Ctx | null): Ctx => ({
  ...FRESH,
  parent,
  pending: [],
});

/** Score line `ln` within `ctx`'s statement, recording it in `out` if wanted. */
export function place(ln: number, ctx: Ctx, p: Scored, out: LineMap): void {
  if (p.record !== null) return placeRecord(ln, ctx, p, out);
  const body = bodyOwner(p, ctx);
  if (body !== null) return void out.set(ln, body);
  if (ctx.owner !== null) out.set(ln, ctx.owner);
  // Without an opener the owner is an earlier statement: a last resort.
  const guess = ctx.waits && ctx.opener === null;
  if (ctx.owner === null || guess) ctx.pending.push(ln);
}

/**
 * A recorded line scores itself, and its statement's lines if it is the first.
 * A statement opened late hands over to its first record below, unless that is
 * the body of a callback, which scores no line but its own.
 */
function placeRecord(ln: number, ctx: Ctx, p: Scored, out: LineMap): void {
  out.set(ln, ln);
  if (ctx.late) ctx.opener = ln;
  const callback = ctx.opener !== null && p.started === ln;
  if (ctx.owner !== null && (!ctx.waits || callback)) return;
  ctx.owner = ln;
  for (const q of ctx.pending) out.set(q, ln);
  ctx.pending = [];
  ctx.waits = false;
}

/** A line starts in `ctx`: from here on a late statement scores by its own. */
export function enterLate(ctx: Ctx): void {
  if (!ctx.late) return;
  ctx.late = false;
  ctx.waits = true;
  ctx.owner = ctx.opener ?? ctx.owner;
}
