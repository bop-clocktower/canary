#!/usr/bin/env node
// The leak check between a built QA site and a public deploy (#1151).
//
//   node scripts/site-leak-check.mjs <site dir>
//
// Runs scripts/check_removed_symbols.mjs over a copy of the site. That script
// is the repo's own gate, and on a built site it is missing three things this
// adds:
//   - It lists files with git, and a build is not a repository.
//   - It calls an empty tree clean, and calls a run without the private
//     denylist clean too. Here both abstain (exit 3).
//   - It prints the matched line. A deploy log is public, so this prints file
//     names only; run the repo's script by hand to see the text.
//
// Exit 0 clean, 1 match, 2 usage, 3 abstained.

import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';

const SCANNER = join(import.meta.dirname, 'check_removed_symbols.mjs');
/** Types the scanner reads. Any other file is copied as `.txt`, which it does. */
const READ_AS_IS = new Set(['.html', '.js', '.json', '.md', '.svg', '.txt']);
const ABSTAINED = 3;

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)));
}

/** Copy the site into a fresh repository the scanner can list and read. */
function stage(site, files, to) {
  cpSync(site, to, { recursive: true });
  for (const rel of files) {
    if (!READ_AS_IS.has(extname(rel))) {
      renameSync(join(to, rel), join(to, `${rel}.txt`));
    }
  }
  execFileSync('git', ['init', '-q'], { cwd: to });
  execFileSync('git', ['add', '-A', '-f'], { cwd: to });
}

/**
 * Without GITHUB_*: under Actions the scanner also judges commit authors, which
 * a built site has none of, and reports a missing denylist as a failure that
 * looks like a match.
 */
const scannerEnv = (root) => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GITHUB_')),
  ),
  CANARY_LEAK_SCAN_ROOT: root,
});

function scan(root) {
  const r = spawnSync(process.execPath, [SCANNER], {
    encoding: 'utf8',
    // One matched line can be a whole feed.
    maxBuffer: 512 * 1024 * 1024,
    env: scannerEnv(root),
  });
  return { status: r.status, out: r.stdout ?? '' };
}

/** The verdict as `[exit code, message]`. */
function verdict(files, { status, out }) {
  const matched = files.filter((f) => out.includes(`  ${f}`));
  if (status === 1 && matched.length) {
    const where = matched.join(', ');
    return [1, `match in: ${where} (text withheld: this log may be public)`];
  }
  // A crash exits 1 too, so a 1 that names no file is not a match.
  if (status !== 0) return [ABSTAINED, 'ABSTAINED: the scanner did not finish'];
  if (out.includes('DEGRADED')) {
    return [
      ABSTAINED,
      'ABSTAINED: no denylist, so company names were not checked. ' +
        'Set CANARY_PROPRIETARY_DENYLIST',
    ];
  }
  return [0, `clean, ${files.length} file(s) checked`];
}

function check(site) {
  let files;
  try {
    files = filesUnder(site);
  } catch (error) {
    return [ABSTAINED, `ABSTAINED: cannot read the site (${error.code})`];
  }
  if (!files.length) return [ABSTAINED, 'ABSTAINED: 0 files to check'];
  const root = mkdtempSync(join(tmpdir(), 'site-leak-check-'));
  try {
    stage(site, files, root);
    return verdict(files, scan(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function main([site, ...rest]) {
  if (!site || site.startsWith('-') || rest.length) {
    console.error('usage: site-leak-check.mjs <site dir>');
    return 2;
  }
  const [code, message] = check(site);
  console.log(`site-leak-check: ${message}`);
  return code;
}

process.exitCode = main(process.argv.slice(2));
