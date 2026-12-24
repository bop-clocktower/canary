// gitblobs -- many files of one commit, read with one git process (#2120).
//
// A pull request can move a whole fixture directory; a process per file took
// 13 seconds for 1,500 of them.

import { spawnSync } from 'node:child_process';

const NEWLINE = 10;
const MAX_BYTES = 1024 ** 3; // the default, 1 MB, is less than one big fixture

/** git's stdout as bytes, or null when it failed. */
function gitBytes(repo, args, input) {
  const opts = { cwd: String(repo), input, maxBuffer: MAX_BYTES };
  const proc = spawnSync('git', args, opts);
  return proc.status === 0 && !proc.error ? proc.stdout : null;
}

/** Read `cat-file --batch` output: one answer per file asked for, in order. */
function readBatch(out, files, texts) {
  let at = 0;
  for (const file of files) {
    const end = out.indexOf(NEWLINE, at);
    // `<oid> <type> <size>` and the content, or one line that says there is none.
    const [, type, size] =
      /^[0-9a-f]+ (\w+) (\d+)$/.exec(out.toString('utf8', at, end)) ?? [];
    at = end + 1;
    if (type === undefined) continue;
    const stop = at + Number(size);
    if (type === 'blob') texts.set(file, out.toString('utf8', at, stop));
    at = stop + 1;
  }
}

/** Those of `files` that are submodules in `base`: a commit, not a file. */
function submodulesAt(repo, base, files) {
  if (!files.length) return [];
  const args = ['ls-tree', '-z', '--full-tree', base, '--', ...files];
  const lines = gitBytes(repo, args)?.toString('utf8').split('\0') ?? [];
  const links = lines.filter((l) => l.startsWith('160000 '));
  return links.map((l) => l.slice(l.indexOf('\t') + 1));
}

/**
 * `file -> text` for each file the commit `base` has. A submodule has the text
 * '', since it holds no test. A file git could not give is not in the map.
 * @returns {Map<string, string>}
 */
export function blobsAt(repo, base, files) {
  const texts = new Map();
  // `--batch` reads one name per line; a name with a newline is not asked for.
  const asked = files.filter((f) => !f.includes('\n'));
  if (base === null || !asked.length) return texts;
  const input = asked.map((f) => `${base}:${f}\n`).join('');
  const out = gitBytes(repo, ['cat-file', '--batch'], input);
  if (out) readBatch(out, asked, texts);
  const missing = asked.filter((f) => !texts.has(f));
  for (const f of submodulesAt(repo, base, missing)) texts.set(f, '');
  return texts;
}
