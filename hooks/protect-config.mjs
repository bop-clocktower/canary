#!/usr/bin/env node
// protect-config.mjs — PreToolUse:Write/Edit hook
// Blocks modifications to Python project config files.
// Fail-open: parse errors and unexpected exceptions log to stderr and exit 0.
// Exit codes: 0 = allow, 2 = block
import { basename } from 'node:path';

const PROTECTED_PATTERNS = [
  /^pyproject\.toml$/,
  /^setup\.cfg$/,
  /^setup\.py$/,
  /^\.ruff\.toml$/,
  /^ruff\.toml$/,
  /^\.flake8$/,
  /^mypy\.ini$/,
  /^\.mypy\.ini$/,
  /^tox\.ini$/,
];

// No dedup with harness's protect-config.js (#1974): this hook BLOCKS, so it
// enforces every pattern above even when harness's hook also guards ruff.toml.
// A project-tree signal cannot prove harness is really enforcing, and a
// doubled BLOCKED message is harmless where a missing one is the bug.
function isProtected(filePath) {
  const base = basename(filePath);
  return PROTECTED_PATTERNS.some((p) => p.test(base));
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf-8');
}

/** Every non-block path fails open the same way: say why, then allow. */
function allow(why) {
  process.stderr.write(`[protect-config] ${why} — allowing (fail-open)\n`);
  process.exit(0);
}

async function main() {
  let raw;
  try {
    raw = await readStdin();
  } catch {
    allow('Could not read stdin');
  }
  if (!raw.trim()) allow('Empty stdin');

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    allow('Could not parse stdin JSON');
  }

  try {
    const filePath = data?.tool_input?.file_path ?? '';
    if (typeof filePath !== 'string' || !filePath) {
      allow('Missing file_path in tool input');
    }

    if (isProtected(filePath)) {
      process.stderr.write(
        `BLOCKED: Modification to protected config file: ${basename(filePath)}. ` +
          'Project config files must not be weakened.\n',
      );
      process.exit(2);
    }
    process.exit(0);
  } catch {
    allow('Unexpected error');
  }
}

main();
