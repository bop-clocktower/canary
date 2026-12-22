#!/usr/bin/env node
// quality-gate.mjs — PostToolUse:Edit/Write hook
// Runs ruff check after Python file edits and warns on violations.
// Never blocks (always exits 0). Warnings go to stderr.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';

import { ruffConfigPresent, standDownFor } from './_harness_dedup.mjs';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf-8');
}

// ruff missing or unspawnable: the hook stays advisory (exit 0) but says so,
// or a lint that never ran is indistinguishable from a clean one (#1946).
// Only the error code is printed, never raw spawn output.
function skippedLine(error) {
  const code = error.code ?? 'unknown error';
  return code === 'ENOENT'
    ? '[quality-gate] ruff not found: Python lint skipped\n'
    : `[quality-gate] ruff could not run (${code}): Python lint skipped\n`;
}

async function main() {
  // Dedup: harness's quality-warner.js (via format-check.js) also runs ruff —
  // but only when it detects a standalone .ruff.toml/ruff.toml. When both that
  // config and a WIRED harness hook (#1974) are present, defer so ruff runs
  // once. With ruff in pyproject.toml (which format-check.js can't see), this
  // hook is the only Python linter, so it keeps running (see #309).
  if (ruffConfigPresent() && standDownFor('quality-warner.js')) {
    process.exit(0);
  }

  let raw;
  try {
    raw = await readStdin();
  } catch {
    process.exit(0);
  }
  if (!raw.trim()) process.exit(0);

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  try {
    const filePath = pythonFileFrom(data);
    if (filePath === null) process.exit(0);
    process.stderr.write(ruffReport(filePath));
    process.exit(0);
  } catch {
    process.exit(0);
  }
}

/** The edited file's path when it is an existing `.py` file, else null. */
function pythonFileFrom(data) {
  const filePath = data?.tool_input?.file_path ?? '';
  if (typeof filePath !== 'string' || !filePath.endsWith('.py')) return null;
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return null;
  return filePath;
}

/**
 * Run ruff on one file and return the line(s) to print. A ruff that could not
 * run says so (#1946), so a skipped lint never reads like a clean one.
 */
function ruffReport(filePath) {
  const result = spawnSync('ruff', ['check', filePath], {
    encoding: 'utf-8',
    timeout: 30_000,
  });
  if (result.error) return skippedLine(result.error);
  if (result.status !== 0) {
    return `[quality-gate] ruff found issues:\n${(result.stdout ?? '').slice(0, 500)}\n`;
  }
  return '[quality-gate] ruff check passed\n';
}

main();
