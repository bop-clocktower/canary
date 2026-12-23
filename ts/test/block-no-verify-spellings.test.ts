/**
 * `hooks/block-no-verify.mjs` catches every spelling bash and git treat as the
 * hook-bypass flag (audit pass 2 finding F6, CWE-693/184).
 *
 * The hook matched regexes over a string with quoted text DELETED, but bash
 * passes a quoted word through with the quotes removed. So a quoted flag, a
 * combined short-flag cluster, a unique long-option abbreviation (git accepts
 * those, gitcli(7)) and a commit after a heredoc opener on the same line all
 * slipped through. The hook now splits the command into shell words.
 *
 * The literal flag in this file is test data for the detector.
 * harness-ignore SEC-AGT-006: definitional, the detector's own test inputs.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HOOK = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'hooks',
  'block-no-verify.mjs',
);

function exitFor(command: string): number | null {
  return spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_input: { command } }),
    encoding: 'utf-8',
  }).status;
}

const FLAG = '--no-' + 'verify';

describe('block-no-verify blocks every spelling of the bypass', () => {
  it.each([
    ['the plain flag', `git commit ${FLAG} -m x`],
    ['a single-quoted flag', `git commit '${FLAG}' -m x`],
    ['a double-quoted flag', `git commit "${FLAG}" -m x`],
    ['a partly quoted flag', `git commit --no-'verify' -m x`],
    ['a backslash-escaped flag', `git commit \\${FLAG} -m x`],
    ['a combined short-flag cluster', 'git commit -anm x'],
    ['-n after another short flag', 'git commit -a -n -m x'],
    ['a unique long-option abbreviation', 'git commit --no-veri -m x'],
    ['git global options first', `git -C repo -c user.name=x commit ${FLAG}`],
    [
      'a commit after a heredoc opener',
      'cat <<EOF && git commit -n\nbody\nEOF',
    ],
    ['a commit after the heredoc body', 'cat <<EOF\nbody\nEOF\ngit commit -n'],
    ['a second command on the line', 'git add . && git commit -n -m x'],
    ['a commit inside $(...)', 'echo $(git commit -n -m x)'],
    ['an absolute git path', `/usr/bin/git commit ${FLAG}`],
    ['an env prefix', `GIT_EDITOR=true git commit ${FLAG}`],
  ])('blocks %s', (_label, command) => {
    expect(exitFor(command)).toBe(2);
  });
});

describe('block-no-verify allows what is not the bypass', () => {
  it.each([
    ['an ordinary commit', 'git commit -m x'],
    ['the flag inside a quoted echo', `echo 'git commit ${FLAG}'`],
    ['the flag inside a commit message', `git commit -m "explain ${FLAG}"`],
    ['the flag as the -m value', `git commit -m ${FLAG}`],
    ['-n as an attached message', 'git commit -mn'],
    ['-n in a later, unrelated command', 'git commit -m x && git log -n 3'],
    ['-n in a pipeline after the commit', 'git commit -m x | head -n 5'],
    ['an ambiguous abbreviation git rejects', 'git commit --no-ver -m x'],
    ['--verbose negated', 'git commit --no-verbose -m x'],
    ['the flag after --, as a pathspec', `git commit -m x -- ${FLAG}`],
    ['the flag in a heredoc body', `cat <<EOF\ngit commit ${FLAG}\nEOF`],
    ['the flag in a comment', `git commit -m x # not ${FLAG}`],
    ['git push with -n (dry run)', 'git push -n'],
  ])('allows %s', (_label, command) => {
    expect(exitFor(command)).toBe(0);
  });
});
