// gitblobs -- many files of one commit, read with one git process (#2120).
//
// A pull request can move a whole fixture directory; a process per file took
// 13 seconds for 1,500 of them.

import { spawnSync } from 'node:child_process';

const NEWLINE = 10;

// A partial clone fetches a missing object over a transport its own config
// names, which the checked-out repo may choose. GIT_NO_LAZY_FETCH stops that;
// older gits need the protocol block (as in lib/source-walk.mjs, #1575).
const OFFLINE = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };

/** git's stdout as bytes, or null when it failed. */
function gitBytes(repo, args, input) {
  const env = { ...process.env, ...OFFLINE };
  // The callers bound what they ask for; the default limit is 1 MB.
  const opts = { cwd: String(repo), env, input, maxBuffer: Infinity };
  const proc = spawnSync('git', args, opts);
  return proc.status === 0 && !proc.error ? proc.stdout : null;
}

const HEADER = /^[0-9a-f]+ (\w+) (\d+)$/;

/** The blobs among `files` that are not over `maxBytes`: `[file, size]`. */
function sizesOf(repo, names, files, maxBytes) {
  const out = gitBytes(repo, ['cat-file', '--batch-check'], names(files));
  const lines = out?.toString('utf8').split('\n') ?? [];
  return files.flatMap((file, i) => {
    const [, type, size] = HEADER.exec(lines[i] ?? '') ?? [];
    return type === 'blob' && Number(size) <= maxBytes
      ? [[file, Number(size)]]
      : [];
  });
}

/** `sized` in groups of at most `maxBytes`, so that one read stays small. */
function groupsOf(sized, maxBytes) {
  const groups = [];
  let left = -1;
  for (const [file, size] of sized) {
    if (size > left || !groups.length) {
      groups.push([]);
      left = maxBytes;
    }
    groups[groups.length - 1].push(file);
    left -= size;
  }
  return groups;
}

/** Read `cat-file --batch` output: one answer per file asked for, in order. */
function readBatch(out, files, texts) {
  let at = 0;
  for (const file of files) {
    const end = out.indexOf(NEWLINE, at);
    const size = HEADER.exec(out.toString('utf8', at, end))?.[2];
    at = end + 1;
    if (size === undefined) continue; // it had one a moment ago
    texts.set(file, out.toString('utf8', at, at + Number(size)));
    at += Number(size) + 1;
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
 * '', since it holds no test. A file git could not give, or one over
 * `maxBytes`, is not in the map.
 * @returns {Map<string, string>}
 */
export function blobsAt(repo, base, files, maxBytes) {
  const texts = new Map();
  // `--batch` reads one name per line; a name with a newline is not asked for.
  const asked = files.filter((f) => !f.includes('\n'));
  if (base === null || !asked.length) return texts;
  const names = (list) => list.map((f) => `${base}:${f}\n`).join('');
  const sized = sizesOf(repo, names, asked, maxBytes);
  for (const group of groupsOf(sized, maxBytes)) {
    const out = gitBytes(repo, ['cat-file', '--batch'], names(group));
    if (out) readBatch(out, group, texts);
  }
  const missing = asked.filter((f) => !texts.has(f));
  for (const f of submodulesAt(repo, base, missing)) texts.set(f, '');
  return texts;
}
