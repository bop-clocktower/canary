/**
 * Python source rewritten so the statement grouping in `continuation.ts`, which
 * reads JavaScript syntax, groups it correctly (#2119). The rewrite keeps every
 * line in place. Read as JavaScript, a `/*` in a `#` comment blanked the rest
 * of the file, and `//` (floor division) blanked the rest of its line.
 */

import { scanLiterals, type Span } from '../../../core/literal-scan.js';

/**
 * `source` without comments, or `null` when a quote opens nothing the scanner
 * could close: then no `#` can be trusted to be a comment.
 */
export function rewritePython(source: string): string | null {
  const out: string[] = [];
  let at = 0;
  for (const [start, end] of outermost(scanLiterals(source, true).whole)) {
    const quote = source.startsWith(source[start]!.repeat(3), start) ? 3 : 1;
    // A template literal is the one JavaScript string that may span lines. Its
    // text is masked: nothing in it means anything to the grouping.
    const text = source.slice(start + quote, end).replace(/\S/g, 's');
    out.push(rewriteCode(source.slice(at, start)), '`', text, '`');
    at = end + quote;
  }
  out.push(rewriteCode(source.slice(at)));
  const code = out.join('');
  return /['"]/.test(code) ? null : code;
}

/** The spans not inside another one (an f-string field holds its own). */
function outermost(spans: Span[]): Span[] {
  let last = -1;
  return [...spans]
    .sort((a, b) => a[0] - b[0])
    .filter(([start, end]) => {
      if (start <= last) return false;
      last = end;
      return true;
    });
}

/** Python's `/` opens no regex and no comment, and its `{` never a block. */
const AS_JS: Readonly<Record<string, string>> = {
  '/': '+',
  '{': '[',
  '}': ']',
};

/**
 * The parts of the code that need a rewrite. A line end after a backslash
 * continues the statement. `else:` and `finally:` have no record of their own,
 * so they run on into the statement below them. Blank lines go with the line
 * end before them, so they stay blank.
 */
const TOKENS = /(?:\b(?:else|finally)[ \t]*:|\\)\s*|[/{}]|[\r\n]\s*/g;

/**
 * The code between two literals. Any other line end is the end of a statement
 * (inside brackets the grouping ignores the `;`). Left to the JavaScript rules,
 * a function's first statement took the hits of its `def` line, which runs at
 * import, so an untested body read as covered.
 */
function rewriteCode(text: string): string {
  return text
    .replace(/#[^\r\n]*/g, '')
    .replace(TOKENS, (token) =>
      /^[\r\n]/.test(token) ? `;${token}` : (AS_JS[token] ?? token),
    );
}
