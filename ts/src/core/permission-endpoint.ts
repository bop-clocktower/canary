/** What a `permission-matrix` endpoint key or name may be (#857, #2069). */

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
 * That `value` (a `kind`, such as a role) has an invisible character, or null.
 * It is named by code point, since printing the value drops it.
 */
export function invisibleProblem(kind: string, value: string): string | null {
  const hidden = [...new Set(value.match(INVISIBLE))].map(codePoint);
  if (hidden.length === 0) return null;
  return (
    `${kind} "${value}" has an invisible character (${hidden.join(', ')}); ` +
    'remove it'
  );
}

/** Why `key` is not a usable endpoint, or null when it is. */
export function endpointProblem(key: string): string | null {
  if (!ENDPOINT.test(key)) {
    return `endpoint "${key}" must be written as "METHOD /path"`;
  }
  const problem = invisibleProblem('endpoint', key);
  return problem && `${problem}, or percent-encode it if the route needs it`;
}
