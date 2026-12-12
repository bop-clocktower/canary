/**
 * Carry merge-base findings across files the branch renamed (#1773).
 *
 * The delta rule compares finding identities, and an identity starts with the
 * file's path. A branch that only MOVES a file therefore read as deleting every
 * finding in it and adding each one back: PR #1862 renamed 43 skill folders,
 * added nothing, and the gate called 29 untouched findings new. The fix
 * compares like with like. Allowancing the new paths would instead exempt
 * those files from every later delta, for good.
 *
 * Input is `git diff -z --name-status -M <base> <head>`. Only `R` entries map:
 * a copy (`C`) leaves its source in place, so the source's findings stay put.
 * A renamed file the branch also edited is still compared finding by finding
 * under its new path, so a violation it really added still fails.
 */

import { readFileSync } from 'node:fs';
import { fail } from './perf-report.mjs';

/** `old path -> new path` for every rename in a `-z --name-status` listing. */
function parseRenames(text) {
  const renames = new Map();
  const fields = text.split('\0');
  let i = 0;
  while (i < fields.length - 1) {
    const status = fields[i];
    const twoPaths = status.startsWith('R') || status.startsWith('C');
    if (status.startsWith('R')) renames.set(fields[i + 1], fields[i + 2]);
    i += twoPaths ? 3 : 2;
  }
  return renames;
}

/** Read the listing, or exit 2: a rename map that was asked for must exist. */
export function readRenames(file) {
  if (file === null) return new Map();
  try {
    return parseRenames(readFileSync(file, 'utf8'));
  } catch (err) {
    return fail(
      2,
      `perf-ratchet: cannot read --renames ${file}: ${err.message}`,
    );
  }
}
