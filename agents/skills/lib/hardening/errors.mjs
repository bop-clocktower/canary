// hardening/errors -- read and parse failures a skill may print (ADR 0051,
// #1906).
//
// On Node 22 a JSON.parse message quotes the bytes it failed on, and a
// filesystem message quotes the path, so `err.message` is file content or a
// planted name. These helpers keep a fixed message plus, at most, a position
// or an errno code, and never forward the message itself.

/** Only a number is taken from the parser's message, never its text. */
const POSITION = /position (\d+)/;

/**
 * A JSON.parse failure as `not valid JSON: <name> at position N`.
 *
 * @param {unknown} exc
 * @returns {string}
 */
export function jsonErrorReason(exc) {
  const err = /** @type {{message?: unknown, name?: string} | undefined} */ (
    exc
  );
  const at = POSITION.exec(String(err?.message));
  const where = at ? `at position ${at[1]}` : '(no position given)';
  return `not valid JSON: ${err?.name ?? 'Error'} ${where}`;
}

/**
 * A filesystem or other runtime error, by code (EACCES, EISDIR) or name.
 *
 * @param {unknown} exc
 * @returns {string}
 */
export function systemErrorReason(exc) {
  const err = /** @type {{code?: string, name?: string} | null} */ (exc);
  return String(err?.code ?? err?.name ?? 'Error');
}
