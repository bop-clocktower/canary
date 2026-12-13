// safe-read -- the containment and content-free error rules every ivy reader
// follows (#1780, parity with canary-batgirl's read.mjs).
//
// SYMLINKS. A symlinked entry can pull a file from outside the scanned tree
// into the report, so no reader follows one: a symlinked test file or
// directory is listed as not read with reason `symlink`, and a symlinked
// --coverage or --history file is refused.
//
// NO CONTENT IN ERRORS. A JSON parser's message quotes the bytes it failed on,
// and a value echoed back from a file is file content too. An error names the
// error and a position, or a filesystem code, and never quotes the input.

import fs from 'node:fs';
import path from 'node:path';

/**
 * An error ivy raised itself about an input. Its message is built from paths
 * and ivy's own words only, so cli.mjs may print it. Anything else thrown
 * while reading is reported by its code alone.
 */
export class InputError extends Error {}

/** Only a number is taken from the parser's message, never its text. */
const POSITION = /position (\d+)/;

/**
 * @param {unknown} exc a JSON.parse failure
 * @returns {string}
 */
export function jsonErrorReason(exc) {
  const err = /** @type {Error} */ (exc);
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
  const err = /** @type {{code?: string, name?: string}} */ (exc);
  return String(err?.code ?? err?.name ?? 'Error');
}

/** Whether `p` itself is a symlink (never follows it). */
export const isSymlink = (p) =>
  fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() === true;

/** Whether `p` is `base` or inside it. Both should already be realpaths. */
export function within(base, p) {
  const rel = path.relative(base, p);
  return !(
    rel === '..' ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel)
  );
}
