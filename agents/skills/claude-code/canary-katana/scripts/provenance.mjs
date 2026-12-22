// provenance -- where a skip `--check --record` writes came from (#1319, #1323).

import fs from 'node:fs';
import path from 'node:path';

import { runGit, ticketFromMessage } from './diffscan.mjs';

/** A commit's author, date, subject and `Ticket:` trailer. */
function commitInfo(repo, sha) {
  const message = runGit(repo, 'show', '-s', '--format=%an%n%aI%n%B', sha);
  const [author, date, subject, ...body] = message.split('\n');
  const ticket = ticketFromMessage([subject, ...body].join('\n'));
  return { sha, author, date, subject, ticket };
}

/** The commit a skip's provenance is read from, or '' when there is none. */
function shaFor(repo, skip) {
  if (skip.unit)
    return runGit(
      repo,
      'log',
      '-1',
      '--diff-filter=A',
      '--format=%H',
      '--',
      skip.file,
    ).trim();
  return runGit(
    repo,
    'blame',
    '--porcelain',
    '-L',
    `${skip.line},${skip.line}`,
    '--',
    skip.file,
  ).split(' ', 1)[0];
}

/**
 * Where a skip came from; null outside git or uncommitted. A marker line's
 * commit is its blame. A parked unit's is the commit that added the file at
 * this path (#1323): blame follows a move back to whoever wrote the suite, but
 * the quarantine is the move.
 */
export function provenance(repo, skip) {
  try {
    const sha = shaFor(repo, skip);
    if (!sha || /^0+$/.test(sha)) return null;
    return isShallowBoundary(repo, sha) ? SHALLOW : commitInfo(repo, sha);
  } catch {
    return null; // missing history is unknown, not fatal
  }
}

/**
 * Provenance withheld: in a shallow clone, the boundary commit has no parents,
 * so it "adds" every file and owns every blamed line. Its author and date
 * would be recorded as a quarantine's, which they are not.
 */
const SHALLOW = Object.freeze({
  sha: '',
  author: '',
  date: '',
  subject: '',
  ticket: '',
  shallow: true,
});

/** Whether `sha` is a boundary of a shallow clone (listed in its `shallow` file). */
function isShallowBoundary(repo, sha) {
  const shallow = runGit(repo, 'rev-parse', '--is-shallow-repository').trim();
  if (shallow !== 'true') return false;
  const file = runGit(repo, 'rev-parse', '--git-path', 'shallow').trim();
  const listed = readLines(path.resolve(String(repo), file));
  return listed.includes(sha);
}

const readLines = (file) => {
  try {
    return fs.readFileSync(file, 'utf8').split('\n');
  } catch {
    return [];
  }
};
