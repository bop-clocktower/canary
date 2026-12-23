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

  // Second review of the scanner: redirections, substitutions, here-strings,
  // arithmetic, ANSI-C quoting and wrapper commands each split or hid words.
  it.each([
    ['the flag after 2>&1', `git commit 2>&1 ${FLAG}`],
    ['-n after &>log', 'git commit &>log -n'],
    ['the flag after >file', `git commit >out ${FLAG}`],
    ['the flag after a $(...) word', `git commit $(echo) ${FLAG}`],
    ['the flag after a backtick word', `git commit \`true\` ${FLAG}`],
    ['a commit inside a quoted $(...)', 'echo "$(git commit -n)"'],
    ['a commit inside quoted backticks', 'echo "`git commit -n`"'],
    ['an ANSI-C quoted flag', `git commit $'${FLAG}'`],
    ['an ANSI-C hex-escaped -n', "git commit $'\\x2dn'"],
    ['a commit after a here-string', 'cat <<<x\ngit commit -n'],
    ['a commit after an arithmetic shift', 'echo $((1<<2))\ngit commit -n'],
    ['a commit after an arithmetic command', '(( x = 1<<2 ))\ngit commit -n'],
    [
      'git behind a wrapper with a git-named value',
      'sudo -u git git commit -n',
    ],
    ['a commit after an unterminated heredoc', 'cat <<EOF\ngit commit -n'],
    ['git --attr-source before commit', `git --attr-source x commit ${FLAG}`],
    // Crashed the scanner, and the hook failed open on the exception.
    ['-n before a trailing ANSI-C backslash', "git commit -n $'\\"],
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
    ['-n in a pipeline after a redirect', 'git commit -m x 2>&1 | head -n 5'],
    ['a message from $(...)', 'git commit -m "$(cat msg)"'],
    [
      'a heredoc message then -n elsewhere',
      'git commit -F - <<EOF\nmsg\nEOF\nls -n',
    ],
  ])('allows %s', (_label, command) => {
    expect(exitFor(command)).toBe(0);
  });
});
