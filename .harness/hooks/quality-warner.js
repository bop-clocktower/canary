#!/usr/bin/env node
// quality-warner.js — PostToolUse:Edit/Write hook (standard profile)
// Runs the project formatter/linter after edits.
// Blocks (exit 2) on real formatter/linter violations; fails open (exit 0)
// when the tool couldn't run at all (missing binary, timeout, usage error).
// Exit codes: 0 = allow, 2 = block
//
// format-check.js is the shared detection core (also usable by any future
// blocking-only entrypoint). It never calls process.exit itself — it returns
// a `status` of 'clean' | 'violations' | 'infra-error' and leaves the
// exit-code policy to the caller. 'violations' means the formatter actually
// spawned and reported real problems (deterministic, reliable — safe to
// block on). 'infra-error' means the tool is absent/misconfigured/timed out
// (ambiguous — stays fail-open so a broken toolchain can't wall off an
// edit).

import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import process from 'node:process';
import { runFormatCheck, readHookInput } from './format-check.js';

// The project root, never the session's cwd. With the cwd inside a nested
// foreign repo, detecting and running the formatter from cwd executed that
// repo's `.prettierrc.js` / `node_modules/.bin/prettier` (CWE-427/829).
const root = canonical(process.env.CLAUDE_PROJECT_DIR || process.cwd());

/** Follow symlinks (macOS `/var` -> `/private/var`) so paths compare. */
function canonical(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/**
 * Does the canonical `file` sit inside a git repo nested under `root`?
 * Prettier resolves its config upward from the file, so formatting such a
 * file would load the nested repo's config even from a project-rooted run.
 * Those are skipped.
 *
 * Sound only because `main` hands the formatter this same canonical path:
 * Prettier searches upward from the path it is given, so checking one path
 * and formatting another (a directory link from a nested or foreign repo
 * into the project) let it walk the foreign tree.
 */
function inNestedRepo(file) {
  for (let d = dirname(file); d !== root && d.startsWith(root + sep);) {
    if (existsSync(join(d, '.git'))) return true;
    d = dirname(d);
  }
  return false;
}

function main() {
  const input = readHookInput(0);
  if (!input) {
    process.exit(0);
  }

  try {
    const filePath = input?.tool_input?.file_path;
    let checked = input;
    if (typeof filePath === 'string' && filePath) {
      const file = canonical(resolve(root, filePath));
      if (inNestedRepo(file)) process.exit(0);
      // The formatter gets the path the guard checked, never the given one.
      checked = {
        ...input,
        tool_input: { ...input.tool_input, file_path: file },
      };
    }
    const result = runFormatCheck(checked, root);
    if (result.status === 'violations') {
      process.stderr.write(`[quality-warner] BLOCKED: ${result.message}\n`);
      process.exit(2);
    }
    if (result.status === 'infra-error') {
      process.stderr.write(`[quality-warner] ${result.message}\n`);
    }
    process.exit(0);
  } catch {
    // Unexpected error — fail open.
    process.exit(0);
  }
}

main();
