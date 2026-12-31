/** Reads a test file the way the vacuity scan needs it. */

import { readFileSync } from 'node:fs';

import { dotAliases } from './path-aliases.js';
import { blankStringContent } from './string-literals.js';

/**
 * The file's text, or the reason it could not be read.
 *
 * An unreadable path is a zero, and it was the worst-shaped one: left to throw,
 * `readFileSync` escaped the command handler, so the CLI printed a raw ENOENT
 * stack and exited **0**. A gate that could not open its input and reported
 * success is precisely the false green the vacuity scan exists to detect.
 *
 * Deliberately a discriminated result rather than `null` plus a module-level
 * `lastError`: a module-level mutable that a function writes to is the first
 * thing `canary-savant` flags, and it would be an odd thing to ship inside the
 * repo's own test-quality tooling.
 */
export type TestSource =
  { ok: true; source: string; code: string } | { ok: false; reason: string };

/**
 * `code` is the source with its strings blanked and no offset moved: a
 * `expect(true).toBe(true)` carried as fixture DATA is not a vacuous test, and
 * a `it(...)` inside a string must not be able to truncate a real test's body
 * (#590).
 *
 * In `source`, a path alias reads as the relative import it stands for.
 */
export function readTestSource(path: string, python: boolean): TestSource {
  let text: string;
  try {
    text = readFileSync(path, 'utf-8');
  } catch (e) {
    const code = (e as { code?: string }).code ?? 'unknown error';
    return { ok: false, reason: `could not be read (${code})` };
  }
  const code = blankStringContent(text, { python, path });
  return {
    ok: true,
    source: python ? text : dotAliases(text, code, path),
    code,
  };
}
