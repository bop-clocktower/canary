// loaddiff -- the diff a run scans, from git or from `--diff-file`.

import fs from 'node:fs';

import { parseDiff } from './diffparse.mjs';
import { diffText, malformedFiles, resolveBase } from './diffscan.mjs';
import { expandMovedOut } from './movedout.mjs';

/** The base ref, or null outside git, where provenance stays unknown. */
function baseOrNull(repo) {
  try {
    return resolveBase(repo, null);
  } catch {
    return null;
  }
}

/**
 * The diff's text and a git `base` when one is resolvable. With `diffFile` it
 * is read verbatim and git is only consulted, best-effort; without it the diff
 * is computed from the repo's own history.
 */
function readText(repo, diffFile) {
  if (!diffFile) {
    const base = resolveBase(repo, null);
    return { text: diffText(repo, base), base };
  }
  if (!fs.existsSync(diffFile)) {
    const err = new Error(`diff file not found: ${diffFile}`);
    err.notFound = true;
    throw err;
  }
  return { text: fs.readFileSync(diffFile, 'utf8'), base: baseOrNull(repo) };
}

/**
 * The diff's `sections` and what is known of it. `scanned` is the denominator
 * probe: reading the diff does not mean it had anything in it to scan.
 */
export function loadDiff(repo, diffFile) {
  const { text, base } = readText(repo, diffFile);
  const files = parseDiff(text);
  return {
    base,
    scanned: text.trim().length > 0,
    malformed: malformedFiles(files),
    ...expandMovedOut(files, { repo, base, ownDiff: !diffFile }),
  };
}
