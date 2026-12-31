// The directory walk the path-taking skill scanners share (#1362).
//
// savant and blackhawk walked whatever was on disk, so agent worktrees kept in
// a gitignored directory were each read as another copy of the whole suite: a
// desk scan reported ~27x the files CI saw. `ignoredPaths` is a port of the
// engine's ts/src/core/ignored-paths.ts. Standard library only.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { visible } from './hardening/visible.mjs';

/**
 * Ignored files and directories under `root`, as `path.join(root, ...)` paths.
 * Empty when git cannot answer, where no ignore rules apply, and when `root`
 * is itself ignored: the caller named it, and filtering would silently scan
 * nothing. `GIT_*` is dropped so a hook's `GIT_DIR` cannot answer instead.
 * @param {string} root
 * @returns {Set<string>}
 */
function ignoredPaths(root) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  // The scanned repository is untrusted: `core.fsmonitor` names a program git
  // runs, and a bare repository committed as plain files brings its own config.
  // A partial clone fetches a missing `.gitignore` over a transport its config
  // names. `GIT_NO_LAZY_FETCH` stops that; older gits need the protocol block.
  const offline = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };
  const safe = ['core.fsmonitor=false', 'safe.bareRepository=explicit'];
  const args = ['ls-files', '-z', '--others', '--ignored'];
  const res = spawnSync(
    'git',
    [
      ...safe.flatMap((setting) => ['-c', setting]),
      ...['-C', root, ...args, '--exclude-standard', '--directory'],
    ],
    {
      env: { ...env, GIT_OPTIONAL_LOCKS: '0', ...offline },
      encoding: 'utf-8',
      maxBuffer: Infinity,
    },
  );
  if (res.error || res.status !== 0) return new Set();
  const listed = res.stdout.split('\0').filter((p) => p !== '');
  if (listed.includes('./')) return new Set();
  return new Set(listed.map((p) => path.join(root, p.replace(/\/$/, ''))));
}

/**
 * Every file under the directory `root`, sorted, minus what git ignores, any
 * directory named in `skipDirs`, and any nested checkout (a directory below
 * the root with its own `.git`). Nested checkouts git does not ignore are
 * returned in `nestedRepos`, so a scan can say it was narrowed.
 * @param {string} root
 * @param {Set<string>} skipDirs
 * @returns {{files: string[], nestedRepos: string[]}}
 */
export function walkSourceFiles(root, skipDirs) {
  const ignored = ignoredPaths(root);
  /** @type {string[]} */
  const files = [];
  /** @type {string[]} */
  const nestedRepos = [];
  /** @param {string} dir */
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (dir !== root && entries.some((e) => e.name === '.git')) {
      nestedRepos.push(dir);
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (skipDirs.has(entry.name) || ignored.has(full)) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  walk(root);
  return { files: files.sort(), nestedRepos };
}

/** @param {string} p */
const partsOf = (p) => p.split(/[\\/]/).filter(Boolean);

/**
 * The files one command-line path contributes: a named file wins if its suffix
 * is supported, and a directory is walked and filtered to test files.
 * @param {string} root
 * @param {{suffixes: string[], skipDirs: Set<string>,
 *   isTestFile: (file: string) => boolean}} rules
 * @param {string[]} nestedRepos - collects the checkouts the walk left out
 * @returns {Generator<string>}
 */
export function* iterSourceFiles(root, rules, nestedRepos) {
  let stat;
  try {
    stat = fs.statSync(root);
  } catch {
    return;
  }
  if (stat.isFile()) {
    if (rules.suffixes.includes(path.extname(root))) yield root;
    return;
  }
  const walked = walkSourceFiles(root, rules.skipDirs);
  nestedRepos.push(...walked.nestedRepos);
  for (const f of walked.files) {
    if (partsOf(f).some((part) => rules.skipDirs.has(part))) continue;
    if (rules.isTestFile(f)) yield f;
  }
}

/**
 * The text of `file`, or null when it cannot be read.
 * @param {string} file
 * @returns {string | null}
 */
export function readSource(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The files that could not be read, named: they were not scanned. */
export function unreadableNote({ unreadable = [] }) {
  if (!unreadable.length) return '';
  const names = unreadable
    .map((f) => `\n  ${visible(f, { quote: false })}`)
    .join('');
  return `\nCould not read, so not scanned (${unreadable.length}):${names}`;
}
