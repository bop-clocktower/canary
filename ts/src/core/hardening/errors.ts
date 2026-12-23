/**
 * hardening/errors -- read and parse failures the CLI may print (ADR 0051,
 * #2004).
 *
 * MUST CHANGE TOGETHER with agents/skills/lib/hardening/errors.mjs. ts/src and
 * agents/skills cannot import each other (ADR 0051), so this is a deliberate
 * copy; ts/test/json-warning-content-free-2004.test.ts runs both on the same
 * inputs and demands the same bytes.
 *
 * On Node 22 a JSON.parse message quotes the bytes it failed on, and a
 * filesystem message quotes the path, so `err.message` is file content or a
 * planted name. These helpers keep a fixed message plus, at most, a position
 * or an errno code, and never forward the message itself.
 */

/** Only a number is taken from the parser's message, never its text. */
const POSITION = /position (\d+)/;

/** A JSON.parse failure as `not valid JSON: <name> at position N`. */
export function jsonErrorReason(exc: unknown): string {
  const err = exc as { message?: unknown; name?: string } | null | undefined;
  const at = POSITION.exec(String(err?.message));
  const where = at ? `at position ${at[1]}` : '(no position given)';
  return `not valid JSON: ${err?.name ?? 'Error'} ${where}`;
}

/** A filesystem or other runtime error, by code (EACCES, EISDIR) or name. */
export function systemErrorReason(exc: unknown): string {
  const err = exc as { code?: string; name?: string } | null | undefined;
  return String(err?.code ?? err?.name ?? 'Error');
}
