// diffscan -- find deleted and newly-skipped tests in a unified diff.
//
// Line-oriented and parser-free so it ships anywhere node does. Classifies each
// event as a REMOVED test (a declaration that left on a `-` line) or a SKIPPED
// test (a skip/xfail/only/fixme marker that arrived on a `+` line), and -- when
// pointed at a git repo -- attaches the commit provenance.
//
// A test flipped in place from `it('x')` to `it.skip('x')` is one event, not
// two: the skip supersedes the removal so the ledger never double-counts it.
//
// The general form of that rule is that a `-` declaration is only a REMOVAL if
// the same (file, title) does not come back on the `+` side. Anything that
// rewrites a declaration line -- a prettier reflow, a `.skip` lifted in place --
// otherwise records a deletion of a test that is still in the tree (#783).

import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { parseDiff } from './diffparse.mjs';

export const Kind = { REMOVED: 'removed', SKIPPED: 'skipped' };

/**
 * `was` is set only when the diff renamed the file: the path the test had.
 * @typedef {{name: string, file: string, kind: string, line: number,
 *            marker: string, was?: string}} Deletion
 */

/** Build a Deletion with defaults. */
function deletion({ name, file, kind, line = 0, marker = '', ...rest }) {
  return { name, file, kind, line, marker, ...rest };
}

/** JSON-contract shape of a Deletion. */
export function deletionToDict(d) {
  return {
    name: d.name,
    file: d.file,
    kind: d.kind,
    line: d.line,
    marker: d.marker,
  };
}

// --- test-file classification ---------------------------------------------

export const TEST_DIR_SEGMENTS = new Set([
  'tests',
  'test',
  '__tests__',
  'e2e',
  'spec',
]);
const TEST_BASENAME_RE =
  /(^test_.*\.py$)|(.*_test\.py$)|(.*\.spec\..+$)|(.*\.test\..+$)/;

/** Does `path` look like a test file? Matches on path segments, not substrings. */
export function isTestFile(p) {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length) return false;
  if (parts.slice(0, -1).some((seg) => TEST_DIR_SEGMENTS.has(seg))) return true;
  return TEST_BASENAME_RE.test(parts[parts.length - 1]);
}

// --- diff parsing ----------------------------------------------------------

const PY_DEF_TEST = /^(?:async\s+)?def\s+(test\w*)\s*\(/;
export const PY_DEF_ANY = /^(?:async\s+)?def\s+(\w+)\s*\(/;
export const PY_SKIP_DEC = /^@(pytest\.mark\.(?:skip|skipif|xfail)\b.*)$/;
export const JS_DECL =
  /\b(?:describe|context|it|test)(?:\.\w+)?\s*\(\s*(['"`])(.*?)\1/;
export const JS_SKIP =
  /\b(xit|xdescribe|fit|fdescribe|(?:it|test|describe|context)\.(?:skip|only|fixme))\s*\(\s*(['"`])(.*?)\2/g;
const mapKey = (file, name) => `${file}\u0000${name}`;

/** A Deletion in one file section of the diff. */
const deletionIn = ({ file, was }, fields) =>
  deletion({ ...fields, file, ...(was === file ? {} : { was }) });

/** Record what one `+` line declares and skips. */
function scanAdded(content, line, section, out) {
  const { file } = section;
  const py = PY_DEF_TEST.exec(content);
  if (py) out.redeclared.add(mapKey(file, py[1]));
  const js = JS_DECL.exec(content);
  if (js) out.redeclared.add(mapKey(file, js[2]));
  for (const [, marker, , name] of content.matchAll(JS_SKIP)) {
    const d = deletionIn(section, { name, kind: Kind.SKIPPED, line, marker });
    out.skipped.set(mapKey(file, name), d);
  }
}

/** Record the test one `-` line declared. */
function scanRemoved(content, line, section, out) {
  const name = PY_DEF_TEST.exec(content)?.[1] ?? JS_DECL.exec(content)?.[2];
  if (name === undefined) return;
  const d = deletionIn(section, { name, kind: Kind.REMOVED, line });
  out.removed.set(mapKey(section.file, name), d);
}

/**
 * A line still in the file. A Python skip decorator marks the next `def`;
 * returns the decorator still waiting for one, or null.
 */
function scanPresent({ content, added, line, marker }, section, out) {
  const dec = added ? PY_SKIP_DEC.exec(content) : null;
  if (dec) return dec[1];
  const def = marker === null ? null : PY_DEF_ANY.exec(content);
  if (def) {
    const fields = { name: def[1], kind: Kind.SKIPPED, marker };
    out.skipped.set(mapKey(section.file, def[1]), deletionIn(section, fields));
  }
  if (added) scanAdded(content, line, section, out);
  return def ? null : marker;
}

function scanHunk(hunk, section, out) {
  // A `-` line is judged by the old path: the test ran there, whatever the
  // file is called now.
  const wasTest = isTestFile(section.was);
  const isTest = isTestFile(section.file);
  let oldLn = hunk.oldStart;
  let line = hunk.newStart;
  let marker = null;
  for (const raw of hunk.lines) {
    const content = raw.replace(/^[-+ ]/, '').trimStart();
    const added = raw[0] === '+';
    if (raw[0] === '-') {
      if (wasTest) scanRemoved(content, oldLn, section, out);
      oldLn += 1;
      continue;
    }
    if (isTest)
      marker = scanPresent({ content, added, line, marker }, section, out);
    line += 1;
    if (!added) oldLn += 1;
  }
}

/** Test files whose hunks do not add up: a deletion in one may be missing. */
export const malformedFiles = (diff) => [
  ...new Set(
    parseDiff(diff)
      .filter((s) => s.malformed && (isTestFile(s.file) || isTestFile(s.was)))
      .map((s) => s.file),
  ),
];

/** Parse a unified diff and return the deletions/skips it introduces. */
export function findDeletions(diff) {
  // `redeclared` is every (file, title) that a `+` line DECLARES. A test whose
  // declaration line merely changed leaves on the `-` side and arrives on the
  // `+` side, so without this the ledger records a deletion for a test that is
  // still there (#783): a prettier reflow of a long signature is enough, and so
  // is lifting a `.skip` in place. The ledger is append-only, so such a row
  // cannot be corrected without the hand-edit the ledger exists to prevent.
  const out = {
    removed: new Map(),
    skipped: new Map(),
    redeclared: new Set(),
  };
  for (const section of parseDiff(diff)) {
    for (const hunk of section.hunks) scanHunk(hunk, section, out);
  }
  const { removed, skipped, redeclared } = out;

  // A re-declared test was MODIFIED, not removed -- drop the phantom deletion.
  // This subsumes the skip-lifted-in-place case as well as the pure reformat,
  // and it is deliberately applied before the supersede step below so that a
  // skip ADDED in place (whose `+` line is both a declaration and a marker) is
  // still reported, as a skip.
  for (const k of redeclared) removed.delete(k);

  // A skip supersedes a removal of the same test: report it once, as a skip.
  const result = new Map();
  for (const [k, d] of removed) result.set(k, d);
  for (const [k, d] of skipped) result.set(k, d);

  return [...result.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name),
  );
}

// --- git plumbing (only ever run against the caller's repo path) -----------

/**
 * @typedef {{sha: string, author: string, date: string, subject: string}} Commit
 */

/** Run git in `repo` and return stdout. Throws on non-zero exit. */
export function runGit(repo, ...args) {
  const proc = spawnSync('git', args, { cwd: String(repo), encoding: 'utf8' });
  if (proc.status !== 0) {
    const err = (proc.stderr || '').trim();
    throw new Error(
      `git ${args.join(' ')} failed: ${err || proc.error?.message || 'nonzero exit'}`,
    );
  }
  return proc.stdout;
}

const BASE_CANDIDATES = [
  'origin/main',
  'origin/master',
  'main',
  'master',
  'develop',
];

/** Does `ref` name a commit in `repo`? */
function refExists(repo, ref) {
  try {
    runGit(repo, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

/** The remote's default branch (`origin/HEAD`, e.g. `origin/main`), or ''. */
function originDefault(repo) {
  try {
    return runGit(
      repo,
      'symbolic-ref',
      '--quiet',
      '--short',
      'refs/remotes/origin/HEAD',
    ).trim();
  } catch {
    return ''; // unset: common on repos created by `git init` + `remote add`
  }
}

/**
 * Resolve the comparison base: the merge-base of HEAD with the repo's
 * mainline. No mainline is assumed, because not every repo integrates on
 * `main` (develop -> uat -> main is common). Sources, first match wins:
 *
 * 1. `ref` -- explicit, returned verbatim.
 * 2. `BASE_REF` -- the consumer's stated integration branch. A bare name is
 *    tried as a local branch, then as `origin/<name>`. When set but
 *    unresolvable this THROWS: quietly diffing against some other branch
 *    would scan a range the caller did not ask for.
 * 3. `GITHUB_BASE_REF` -- the PR's own base in GitHub Actions, as
 *    `origin/<base>`. Skipped when unfetched (shallow checkouts).
 * 4. `origin/HEAD` -- the remote's default branch, when the clone records it.
 * 5. BASE_CANDIDATES, then HEAD's parent (the historical behaviour).
 */
export function resolveBase(repo, ref, env = process.env) {
  if (ref) return ref;
  const mainline = explicitMainline(repo, env) || inferredMainline(repo, env);
  if (mainline) return runGit(repo, 'merge-base', 'HEAD', mainline).trim();
  return runGit(repo, 'rev-parse', 'HEAD~1').trim();
}

/** Source 2: the ref `BASE_REF` names, or '' when unset. Throws when set but unresolvable. */
function explicitMainline(repo, env) {
  const explicit = (env.BASE_REF ?? '').trim();
  if (!explicit) return '';
  // Keyed on the `origin/` prefix, not on any `/`: `release/9` is a bare
  // branch name too.
  const tries = explicit.startsWith('origin/')
    ? [explicit]
    : [explicit, `origin/${explicit}`];
  const found = tries.find((r) => refExists(repo, r));
  if (!found) {
    throw new Error(
      `BASE_REF=${explicit} does not resolve (tried ${tries.join(', ')}); ` +
        'fetch it or unset BASE_REF',
    );
  }
  return found;
}

/** Sources 3-5 (bar HEAD's parent): the first of them that exists, or ''. */
function inferredMainline(repo, env) {
  const prBase = (env.GITHUB_BASE_REF ?? '').trim();
  const candidates = [
    ...(prBase ? [`origin/${prBase}`] : []),
    originDefault(repo),
    ...BASE_CANDIDATES,
  ].filter(Boolean);
  return candidates.find((r) => refExists(repo, r)) ?? '';
}

/** Unified diff from `base` to HEAD. */
export function diffText(repo, base) {
  return runGit(repo, 'diff', base, 'HEAD');
}

/**
 * Provenance of the most recent commit in base..HEAD touching `path`.
 * @returns {Commit|null} null when no commit in the range changed the path.
 */
/**
 * The bug a quarantine is waiting on, read from the commit's `Ticket:` trailer.
 *
 * A trailer rather than a scan of the message for anything issue-shaped, because
 * a WRONG ticket link is worse than none: it points a reader confidently at the
 * wrong bug, and the patterns that would catch `PROJ-1234` also catch `UTF-8` and
 * `SHA-1`. Guessing is the one thing this skill does not do -- an absent trailer
 * is recorded as empty, which is honest and visible, rather than as a plausible
 * match that nobody re-checks.
 *
 * `Bug:` and `Tracked:` are accepted as aliases because both already appear in
 * practice. The LAST match wins, following git's own trailer convention that the
 * final block is the authoritative one -- so an amended commit corrects rather
 * than duplicates.
 *
 * The value is recorded verbatim, whatever it is: a key (`PROJ-4471`), a URL,
 * or several. Katana cannot know one org's issue tracker from another's, and
 * turning a key into a link is the consuming tool's job.
 */
export function ticketFromMessage(message) {
  if (!message) return '';
  let found = '';
  for (const line of String(message).split(/\r?\n/)) {
    const m = /^\s*(?:ticket|bug|tracked)\s*:\s*(\S.*?)\s*$/i.exec(line);
    if (m) found = m[1];
  }
  return found;
}

export function commitForFile(repo, base, filePath) {
  // `%b` (the body) follows the subject so a `Ticket:` trailer is readable. It
  // is multi-line, so everything from index 3 onward is the message and only
  // index 3 is the subject -- the four-field parse below is unchanged for the
  // fields that were already here.
  const fmt = '%H%n%an%n%aI%n%s%n%b';
  const out = runGit(
    repo,
    'log',
    '-1',
    `--format=${fmt}`,
    `${base}..HEAD`,
    '--',
    filePath,
  );
  // Emulate Python splitlines(): drop a single trailing empty line.
  const raw = out.split(/\r?\n/);
  const parts =
    raw.length && raw[raw.length - 1] === '' ? raw.slice(0, -1) : raw;
  if (parts.length < 4) return null;
  const message = parts.slice(3).join('\n');
  return {
    sha: parts[0],
    author: parts[1],
    date: parts[2],
    subject: parts[3],
    ticket: ticketFromMessage(message),
  };
}
