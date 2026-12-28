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

// The containment predicate and the content-free reasons are the shared ones
// (lib/hardening, ADR 0051); ivy's readers import them from here.
export {
  jsonErrorReason,
  systemErrorReason,
} from '../../../lib/hardening/errors.mjs';
export { within } from '../../../lib/hardening/paths.mjs';

/**
 * An error ivy raised itself about an input. Its message is built from paths
 * and ivy's own words only, so cli.mjs may print it. Anything else thrown
 * while reading is reported by its code alone.
 */
export class InputError extends Error {}

/** Whether `p` itself is a symlink (never follows it). */
export const isSymlink = (p) =>
  fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() === true;
