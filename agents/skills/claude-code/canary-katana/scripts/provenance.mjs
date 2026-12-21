// provenance -- where a skip `--check --record` writes came from (#1319, #1323).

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
    return !sha || /^0+$/.test(sha) ? null : commitInfo(repo, sha);
  } catch {
    return null; // missing history is unknown, not fatal
  }
}
