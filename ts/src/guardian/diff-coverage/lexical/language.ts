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
  if (C_STYLE.has(ext)) return readCStyle(source);
  const python = PYTHON.has(ext) ? rewritePython(source) : null;
  if (python === null) return readRaw(source);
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
 * No comment is stripped, so comment lines count as code too. The grouping only
 * serves lines above the first record: a misread one lends a covered line's hits.
 */
function readRaw(source: string): SourceReading {
  const lines = numbered(source);
  // Lines above the first record have no record to fall back on, so the
  // JavaScript reading gets a say too: it may group one the raw text cannot.
  const code = [{ lines, whole: false }, ...readJavaScript(source).code];
  return { code, loose: lines, unsupported: true };
}

/** A line that reads as a comment on its own: `//`, `/*`, ` * text`, ` *\/`. */
const LOOKS_LIKE_COMMENT = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$))/;

/**
 * The JavaScript reading, except that a line it dropped still counts when the
 * line does not look like a comment: a PHP `# src/*.php` or a raw string may
 * have opened the block. A string it cannot follow leaves nothing to trust.
 */
function readCStyle(source: string): SourceReading {
  const js = readJavaScript(source);
  if (/<<</.test(source) || js.code.some(leavesQuoteOpen)) {
    return readRaw(source);
  }
  const loose = numbered(source).map((line, ln) => {
    const dropped = js.code.every(({ lines }) => lines[ln]!.trim() === '');
    if (!dropped) return js.loose[ln] ?? '';
    return LOOKS_LIKE_COMMENT.test(line) ? '' : line;
  });
  return { ...js, loose };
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
