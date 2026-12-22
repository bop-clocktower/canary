#!/usr/bin/env node
// protect-config.mjs — PreToolUse:Write/Edit hook
// Blocks modifications to Python project config files.
// Fail-open: parse errors and unexpected exceptions log to stderr and exit 0.
// Exit codes: 0 = allow, 2 = block
import { basename } from 'node:path';

import { standDownFor } from './_harness_dedup.mjs';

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

// Patterns harness's protect-config.js already guards. When that hook is wired
// in project settings (not merely on disk, #1974) we cede these to it and
// enforce only the Python-unique configs, so ruff.toml edits aren't
// double-blocked (see #309). The wiring is checked only for a ceded file, so
// the stand-down line appears only when the hand-over actually happens.
const HARNESS_COVERED = new Set(['^\\.ruff\\.toml$', '^ruff\\.toml$']);

function matching(filePath) {
  const base = basename(filePath);
  return PROTECTED_PATTERNS.filter((p) => p.test(base));
}

function isProtected(filePath) {
  const hits = matching(filePath);
  if (hits.length === 0) return false;
  const ceded = hits.every((p) => HARNESS_COVERED.has(p.source));
  return !(ceded && standDownFor('protect-config.js'));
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
