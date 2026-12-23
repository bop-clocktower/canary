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
const lexicalRoot = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const root = canonical(lexicalRoot);

/** Follow symlinks (macOS `/var` -> `/private/var`) so paths compare. */
function canonical(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/**
 * Does `filePath` sit inside a git repo nested under `root`? Prettier resolves
 * its config upward from the file, so formatting such a file would load the
 * nested repo's config even from a project-rooted run. Those are skipped.
 *
 * Both parent chains are checked. Prettier searches upward from the path it
 * is handed (the lexical chain), so a directory symlink inside a nested repo
 * that points back into the project canonicalises clean yet still walks
 * Prettier through the nested repo. Each chain stops at its own root, so a
 * project reached through a link (macOS `/var`) does not end the walk early.
 */
function inNestedRepo(filePath) {
  const lexical = dirname(resolve(lexicalRoot, filePath));
  return (
    nestedGitBelow(lexical, [lexicalRoot, root]) ||
    nestedGitBelow(canonical(lexical), [root])
  );
}

/** Is there a `.git` in `dir` or a parent strictly below one of `roots`? */
function nestedGitBelow(dir, roots) {
  const below = (d) => roots.some((r) => d !== r && d.startsWith(r + sep));
  for (let d = dir; below(d); d = dirname(d)) {
    if (existsSync(join(d, '.git'))) return true;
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
    if (typeof filePath === 'string' && filePath && inNestedRepo(filePath)) {
      process.exit(0);
    }
    const result = runFormatCheck(input, root);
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
