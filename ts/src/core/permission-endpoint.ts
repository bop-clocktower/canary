/** What a `permission-matrix` endpoint key may be (#857, #2069). */

// Backtick, `$` and backslash are excluded from paths because the path is
// spliced into a generated template literal.
export const ENDPOINT = /^([A-Z]+)\s+(\/[^\s`$\\]*)$/;

// Characters a reader of the generated suite cannot see: the control and
// format classes of the ADR 0051 policy (hardening/text.ts). A tab is not one:
// it may align a key, and only as the gap before the path.
const INVISIBLE = /(?!\t)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const codePoint = (c: string): string =>
  `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

/**
 * Why `key` is not a usable endpoint, or null when it is. An invisible
 * character is named by code point, since printing the key drops it.
 */
export function endpointProblem(key: string): string | null {
  if (!ENDPOINT.test(key)) {
    return `endpoint "${key}" must be written as "METHOD /path"`;
  }
  const hidden = [...new Set(key.match(INVISIBLE))].map(codePoint);
  if (hidden.length === 0) return null;
  return (
    `endpoint "${key}" has an invisible character (${hidden.join(', ')}); ` +
    'remove it, or percent-encode it if the route needs it'
  );
}
