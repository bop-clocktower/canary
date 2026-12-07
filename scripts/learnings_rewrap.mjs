#!/usr/bin/env node
// Rewrap the new overlong lines of the STAGED `.harness/learnings.md` (#1820).
//
// Harness skills append each learning as one unwrapped bullet, and the
// required `docs-lint` check runs MD013 at 80 columns on this file (#1815).
// The pre-commit hook runs this before markdownlint, so a skill append reaches
// CI already wrapped and nobody rewraps lines they did not write. The wrapping
// rules live in `scripts/lib/learnings-wrap.mjs`.
//
// It edits the INDEX, not the working tree, so a partially staged file keeps
// its unstaged hunks out of the commit (`git add` would sweep them in). The
// working tree is updated too, but only when it held exactly the staged
// content; otherwise it is left for the author and the script says so.
//
// Usage: `node scripts/learnings_rewrap.mjs [--file <path>]`, run from the
// repository root (the hook's working directory). Default path:
// `.harness/learnings.md`.
//
// Exit codes: 0 = rewrapped, nothing to rewrap, or the file is not staged
// (said explicitly, never silently); 2 = a git step failed.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { rewrapNewLines } from './lib/learnings-wrap.mjs';

const TAG = '[learnings-rewrap]';

function git(args, input) {
  return execFileSync('git', args, {
    encoding: 'utf-8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** `--file <path>`, else the repo's learnings file. */
function targetFile(argv) {
  const flag = argv.indexOf('--file');
  return flag === -1 || flag === argv.length - 1
    ? '.harness/learnings.md'
    : argv[flag + 1];
}

/** The file's HEAD content; '' when it has none (new file, first commit). */
function headContent(file) {
  try {
    return git(['show', `HEAD:${file}`]);
  } catch {
    return '';
  }
}

/**
 * Stage `text` as `file`'s content without touching other hunks, then mirror
 * it to the working tree only when that still held exactly `before`.
 */
function writeBack(file, before, text, wrapped) {
  const [mode] = git(['ls-files', '--stage', '--', file]).split(' ');
  const sha = git(['hash-object', '-w', '--stdin'], text).trim();
  git(['update-index', '--cacheinfo', `${mode},${sha},${file}`]);

  let worktree = null;
  try {
    worktree = readFileSync(file, 'utf-8');
  } catch {
    // Deleted from the working tree after staging; the index is what commits.
  }
  if (worktree === before) {
    writeFileSync(file, text);
    process.stdout.write(`${TAG} ${file}: rewrapped ${wrapped} new line(s)\n`);
    return;
  }
  process.stdout.write(
    `${TAG} ${file}: rewrapped ${wrapped} new line(s) in the index only; ` +
      'the working tree has unstaged edits and was left as is\n',
  );
}

function main(argv) {
  const file = targetFile(argv);
  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=AM']);
  if (!staged.split('\n').includes(file)) {
    process.stdout.write(`${TAG} ${file} is not staged — nothing checked\n`);
    return 0;
  }

  const before = git(['show', `:${file}`]);
  const { text, wrapped } = rewrapNewLines(before, headContent(file));
  if (wrapped === 0) {
    process.stdout.write(`${TAG} ${file}: no new line past 80 columns\n`);
    return 0;
  }
  writeBack(file, before, text, wrapped);
  return 0;
}

try {
  process.exit(main(process.argv.slice(2)));
} catch (err) {
  const detail = err?.stderr?.toString().trim() || err?.message || String(err);
  process.stdout.write(`${TAG} FAILED — ${detail}\n`);
  process.exit(2);
}
