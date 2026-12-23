/**
 * `hooks/block-no-verify.mjs` catches every spelling bash and git treat as the
 * hook-bypass flag (audit pass 2 finding F6, CWE-693/184).
 *
 * The hook matched regexes over a string with quoted text DELETED, but bash
 * passes a quoted word through with the quotes removed. So a quoted flag, a
 * combined short-flag cluster, a unique long-option abbreviation (git accepts
 * those, gitcli(7)) and a commit after a heredoc opener on the same line all
 * slipped through. The hook is now strict: it removes quoting as bash would
 * and blocks on `git ... commit ... <bypass-looking token>` anywhere. The
 * cases a word parser missed are kept as regression cases, and the false
 * positives that failing closed costs are pinned too, so a change to either
 * side is deliberate.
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
    // Third review: constructs a static reader cannot follow exactly now
    // fail closed on a loose scan instead of trusting the word parser.
    [
      'the flag after a quoted heredoc message with an apostrophe',
      `git commit -m "$(cat <<'EOF'\nit's done\nEOF\n)" ${FLAG}`,
    ],
    ['a commit inside process substitution', 'cat <(git commit -n -m x)'],
    ['a commit inside bash -c', "bash -c 'git commit -n -m x'"],
    ['a commit inside eval', 'eval "git commit -n -m x"'],
    ['an ANSI-C hex-spelled long flag', "git commit $'\\x2d\\x2dno-verify'"],
    ['an escaped backtick inside backticks', 'echo `echo \\`git commit -n\\``'],
    [
      'a commit in an unquoted heredoc substitution',
      'cat <<EOF\n$(git commit -n)\nEOF',
    ],
    // Deliberate false positive: beside a heredoc or substitution only the
    // loose scan runs too, and it cannot tell a later command's -n apart.
    [
      '-n later in a command with a heredoc',
      'git commit -F - <<EOF\nmsg\nEOF\nls -n',
    ],
    // Fourth review: bodies and strings a shell or interpreter runs.
    ['a quoted heredoc fed to bash', "bash <<'EOF'\ngit commit -n\nEOF"],
    ['a quoted heredoc piped to sh', "cat <<'EOF' | sh\ngit commit -n\nEOF"],
    [
      'a quoted heredoc fed to python',
      "python3 <<'EOF'\nimport os; os.system('git commit -n')\nEOF",
    ],
    [
      'a commit in python -c',
      `python3 -c "import os; os.system('git commit -n')"`,
    ],
    ['a commit sent over ssh', "ssh host 'git commit -n -m x'"],
    ['-n with an attached digit in sh -c', "sh -c 'git commit -n1 -m x'"],
    // Fifth review: covered by the strict check without special cases.
    [
      'a python argv list with no spaces',
      `python3 -c "import subprocess;subprocess.run(['git','commit','-n'])"`,
    ],
    ['a node argv list', `node -e "spawn('git',['commit','${FLAG}'])"`],
    ['echo piped to an interpreter', "echo 'git commit -n' | python3"],
    ['commit spelled with ANSI-C quoting', "git com$'m'it -n"],
    ['the whole word in ANSI-C quoting', `git $'commit' ${FLAG}`],
    ['a heredoc fed to make', "make -f - <<'EOF'\nx:\n\tgit commit -n\nEOF"],
    // Review of the strict check: escapes and brace expansion.
    [
      'an ANSI-C newline before the commit',
      "bash -c $'cd repo\\ngit commit -n'",
    ],
    ['an ANSI-C tab before -n', `git $'commit\\t-n'`],
    ['a brace-expanded -n', 'git commit -{n,}'],
    ['a brace-expanded commit word', 'git com{m,}it -n'],
    ['a brace-expanded git word', '{gi,x}t commit -n'],
    ['a brace range reaching n', 'git commit -{m..n}'],
    // Sixth review: expansions must add readings, never replace them.
    ['a group command with a comma', '{ echo a,b; git commit -n; }'],
    ['a function body with a comma', 'f() { echo a,b; git commit -n; }; f'],
    ['a command over 64 KiB', `git commit -m x ${'a'.repeat(70_000)}`],
    // Seventh review: quoted space or ';' inside a brace group.
    ['a brace group with a quoted space', "git commit -{n,m'fix it'}"],
    ['a brace group with a quoted semicolon', "git commit -{n,m'a;b'}"],
    // Eighth review: literal readings of groups, and unresolved braces.
    ['a group command holding a brace -n', '{ git commit -m a,b -{n,mx}; }'],
    [
      'a function body holding a brace -n',
      'f() { git commit -m a,b -{n,mx}; }; f',
    ],
    ['a nested group the scanner leaves', 'git commit -{n{x},m}'],
    [
      'a wide range before a brace -n',
      `${'{\u0001..\uffff}'.repeat(4)} git commit -{n,}`,
    ],
    // Ninth review: joined alternatives, and literal groups inside a group.
    ['alternatives that join into the bypass', 'git {commit,-n}'],
    ['joined alternatives with a word prefix', 'git co{mmit,} -n'],
    ['joined alternatives, flag in a quoted one', "git co{mmit,'x -n'}"],
    ['joined alternatives with a suffix', "git {comm,'x -'}{it,n}"],
    ['a literal group inside an expanding one', 'git commit -{n{x},m}'],
    ['a literal group hiding the commit word', 'git {commit{x},y} -n'],
    ['a stray closing brace', 'git commit -n}'],
    [
      'nesting too deep to check',
      `${'{'.repeat(70)}a${'}'.repeat(70)} git commit -{n,}`,
    ],
    // Crashed the scanner, and the hook failed open on the exception.
    ['-n before a trailing ANSI-C backslash', "git commit -n $'\\"],
  ])('blocks %s', (_label, command) => {
    expect(exitFor(command)).toBe(2);
  });
});

describe('block-no-verify allows what is not the bypass', () => {
  it.each([
    ['an ordinary commit', 'git commit -m x'],
    ['an ambiguous abbreviation git rejects', 'git commit --no-ver -m x'],
    ['--verbose negated', 'git commit --no-verbose -m x'],
    ['git push with -n (dry run)', 'git push -n'],
    ['git log -n on its own', 'git log -n 3'],
    ['a commit then a log', 'git commit -m x && git log --oneline -1'],
    [
      'the usual heredoc commit message',
      'git commit -m "$(cat <<\'EOF\'\nfix(hooks): tighten the check\n\nWhy it changed.\nEOF\n)"',
    ],
    ['an amend with no edit', 'git commit --amend --no-edit'],
    ['a nested JS object literal', 'node -e "f({a:1,b:{c:2}})"'],
    ['a jq object filter', "jq '{a: .x, b: {c: 1}}' data.json"],
    [
      'brace expansion with no git',
      'mkdir -p out/{a,b,c}/{d,e,f}/{g,h,i}/{j,k,l}',
    ],
    ['a message from $(...)', 'git commit -m "$(cat msg)"'],
  ])('allows %s', (_label, command) => {
    expect(exitFor(command)).toBe(0);
  });

  // Failing closed costs these: each blocks on purpose. Run the commit on its
  // own, or take the message from a file (`git commit -F msg.txt`).
  describe('block-no-verify deliberate false positives', () => {
    it.each([
      ['the flag inside a quoted echo', `echo 'git commit ${FLAG}'`],
      ['the flag inside a commit message', `git commit -m "explain ${FLAG}"`],
      ['the flag as the -m value', `git commit -m ${FLAG}`],
      ['-n as an attached message', 'git commit -mn'],
      ['-n in a later, unrelated command', 'git commit -m x && git log -n 3'],
      ['-n in a pipeline after the commit', 'git commit -m x | head -n 5'],
      ['the flag after --, as a pathspec', `git commit -m x -- ${FLAG}`],
      ['the flag in a heredoc body', `cat <<EOF\ngit commit ${FLAG}\nEOF`],
      ['the flag in a comment', `git commit -m x # not ${FLAG}`],
      ['-n in a pipeline after a redirect', 'git commit -m x 2>&1 | head -n 5'],
      [
        'a -m message that quotes the bypass',
        'git commit -m "never git commit -n"',
      ],
      [
        'a quoted-heredoc message that mentions the flag',
        `git commit -m "$(cat <<'EOF'\nWhy ${FLAG} and -n are blocked\nEOF\n)"`,
      ],
    ])('blocks %s', (_label, command) => {
      expect(exitFor(command)).toBe(2);
    });
  });

  it('blocks brace expansion too large to check', () => {
    expect(exitFor(`echo ${'{a,b}'.repeat(16)}`)).toBe(2);
  });
});

// A timed-out hook does not block, so the check must stay linear: repeated
// `git commit` was cubic under an earlier lazy pattern.
describe('block-no-verify stays fast on large input', () => {
  it('allows a large command that never mentions commit', () => {
    expect(exitFor(`echo ${'a'.repeat(17_000)}`)).toBe(0);
  });

  it('decides a long unclosed brace list quickly', () => {
    const started = Date.now();
    exitFor(`git commit {${'a,'.repeat(20_000)}`);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('decides thousands of single-alternative brace groups quickly', () => {
    const started = Date.now();
    exitFor(`git commit ${'{a..a}'.repeat(10_000)}`);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('decides repeated git commit words quickly', () => {
    const started = Date.now();
    expect(exitFor(`$( ${'git commit '.repeat(1_480)}`)).toBe(0);
    // A pathological guard only: the cubic pattern took 40 s at 4,000 repeats.
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
