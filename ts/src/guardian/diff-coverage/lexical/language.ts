/**
 * Which comment and string rules a changed file's source is read with (#2119).
 * Every language used to be read as JavaScript, so text that is no comment in
 * its own language could blank the lines after it and hide them.
 *
 * The rule for all of them: when in doubt a line is code, never a comment.
 */

import { extname } from 'node:path';

import { splitLines } from '../types.js';
import { stepLiteral, stripComments, type Literals } from './comments.js';
import { rewritePython } from './python.js';

/** Source lines, 1-based (index 0 is unused). */
type Lines = string[];

interface SourceReading {
  /** Comment-free code to group into statements, the most trusted first. */
  code: { lines: Lines; whole: boolean }[];
  /** Lines that count as code even when no reading grouped them. */
  loose: Lines;
  /** The rules do not fit the language, so `loose` outranks the grouping. */
  unsupported?: true;
}

const JAVASCRIPT = new Set('.ts .tsx .mts .cts .js .jsx .mjs .cjs'.split(' '));
const PYTHON = new Set(['.py', '.pyi']);
/** `//` and `/*` comments, but string rules JavaScript's only approximate. */
const C_STYLE = new Set(
  (
    '.vue .svelte .astro .php .java .kt .kts .scala .groovy .cs .go .rs ' +
    '.c .h .cc .cpp .cxx .hpp .hh .m .mm .swift .dart'
  ).split(' '),
);

/** Read `source` by the rules of the language `path` names. */
export function readByLanguage(source: string, path: string): SourceReading {
  const ext = extname(path).toLowerCase();
  if (JAVASCRIPT.has(ext)) return readJavaScript(source);
  if (C_STYLE.has(ext)) return readCStyle(source, ext);
  const python = PYTHON.has(ext) ? rewritePython(source) : null;
  if (python === null) return readRaw(source, numbered(source));
  return { code: [{ lines: numbered(python), whole: false }], loose: [] };
}

const numbered = (text: string): Lines => ['', ...splitLines(text)];

/**
 * Where the two readings of the source differ, one has misread a literal and
 * may have dropped code as a comment. Then a line counts if either reading
 * keeps it. The line by line reading goes first: it is the one that recovers.
 */
function readJavaScript(source: string): SourceReading {
  const flat = numbered(stripComments(source, false));
  const whole = numbered(stripComments(source));
  const code = [{ lines: flat, whole: false }];
  if (whole.every((line, ln) => line === flat[ln])) return { code, loose: [] };
  code.push({ lines: whole, whole: true });
  return { code, loose: whole };
}

/**
 * The grouping of `lines` is not trusted and only serves lines above the first
 * record: a misread one lends a covered line's hits.
 */
function readRaw(source: string, lines: Lines): SourceReading {
  // Lines above the first record have no record to fall back on, so the
  // JavaScript reading gets a say too: it may group one the raw text cannot.
  const code = [{ lines, whole: false }, ...readJavaScript(source).code];
  return { code, loose: lines, unsupported: true };
}

/**
 * The JavaScript reading, except that a line it dropped still counts unless it
 * is a comment on its own terms: a PHP `# src/*.php` or a raw string may have
 * opened the block. A string it cannot follow leaves only those comments out.
 */
function readCStyle(source: string, ext: string): SourceReading {
  const js = readJavaScript(source);
  const raw = numbered(source);
  const dropped = raw.map((_, ln) =>
    js.code.every(({ lines }) => lines[ln]!.trim() === ''),
  );
  const comment = commentLines(raw, dropped, hasNoOpenText(source, ext));
  const kept = raw.map((line, ln) => (comment[ln] ? '' : line));
  if (/<<</.test(source) || js.code.some(leavesQuoteOpen)) {
    return readRaw(source, kept);
  }
  const loose = kept.map((line, ln) =>
    dropped[ln] ? line : (js.loose[ln] ?? ''),
  );
  return { ...js, loose };
}

/**
 * Which of the `dropped` lines are comments: one starting with `//` or `/*`,
 * and one starting with `*` in a block that the start of a line opened. With
 * `bodies`, every line of such a block.
 */
function commentLines(
  raw: Lines,
  dropped: boolean[],
  bodies: boolean,
): boolean[] {
  let inBlock = false;
  return raw.map((line, ln) => {
    const text = line.trim();
    const opens = text.startsWith('/*');
    const inside = inBlock;
    inBlock = (opens || inside) && !text.includes('*/', opens ? 2 : 0);
    if (!dropped[ln]) return false;
    if (opens || text.startsWith('//')) return true;
    return inside && (bodies || /^\*(?:\s|\/|$)/.test(text));
  });
}

/** A raw string, or a string continued on a line that starts with `/*`. */
const C_OPEN_TEXT = /R"[^\s"()\\]*\(|\\\r?\n\s*\/\*/;
/**
 * What a file must hold for text, not code, to start one of its lines. Without
 * it, a line that starts with `/*` opens a real comment. The languages missing
 * here have plain strings or markup that run over lines.
 */
const OPEN_TEXT: Readonly<Record<string, RegExp>> = {
  '.java': /"""/,
  '.kt': /"""/,
  '.kts': /"""/,
  '.dart': /"""|'''/,
  '.swift': /"""|#["/]/,
  '.cs': /"""|@\$?"/,
  // A raw string is read as a template, but `\` and `${` mean nothing in it.
  '.go': /\\`|\$\{/,
  ...Object.fromEntries(
    '.c .h .cc .cpp .cxx .hpp .hh .m .mm'
      .split(' ')
      .map((ext) => [ext, C_OPEN_TEXT]),
  ),
};

/** True if no string of the file can hold a line that starts with `/*`. */
function hasNoOpenText(source: string, ext: string): boolean {
  return OPEN_TEXT[ext]?.test(source) === false;
}

/** True if a `'` or `"` is still open at a line's end: no JavaScript string. */
function leavesQuoteOpen({ lines }: { lines: Lines }): boolean {
  const literals: Literals = { open: [], whole: true };
  return lines.some((line) => {
    for (let i = 0; i < line.length; i++) {
      i = stepLiteral(line, i, literals) ?? i;
    }
    const top = literals.open.at(-1);
    return top === "'" || top === '"';
  });
}
