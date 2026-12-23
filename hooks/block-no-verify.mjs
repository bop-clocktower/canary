#!/usr/bin/env node
// block-no-verify.mjs — PreToolUse:Bash hook
// This hook exists to DETECT the bypass flag; every occurrence of the literal
// below is the detection pattern, not a bypass. Hence the SEC-AGT-006 waivers.
// harness-ignore SEC-AGT-006: definitional — this IS the detection pattern.
// Blocks git commands that use --no-verify to skip hooks.
// Exit codes: 0 = allow, 2 = block

// Detection works on shell WORDS, the way bash hands them to git (audit F6,
// CWE-693/184). Regexes over a string with quoted text deleted missed a
// quoted flag, a short-flag cluster, a long-option abbreviation, and a commit
// on a heredoc opener line, and flagged `-n` in a later unrelated command.
//
// Where the parser's reading could differ from bash's (substitutions,
// heredocs, ANSI-C quoting, `eval`, `sh -c`), a loose de-quoted scan also
// blocks, so an unmodelled construct fails closed rather than open.
//
// This is a guardrail against an agent, not a sandbox: variables, aliases and
// `-c core.hooksPath=` still get past any static reading of the command. CI
// re-runs every gate the hooks run, and that is the real control.

/**
 * Split `cmd` into simple commands, each a list of words with quotes removed.
 *
 * Modelled closely enough that no word can hide from the check:
 *   - a redirection (`2>&1`, `&>log`, `>file`, `<<<word`) is one unit, its fd
 *     and target dropped, never a command boundary;
 *   - `$(...)`, backticks and `$((...))` are lexed recursively, inside double
 *     quotes too, and leave a placeholder in the surrounding word;
 *   - `$'...'` is decoded (ANSI-C escapes) and `$"..."` is a double quote;
 *   - heredoc bodies are skipped, but the rest of the opener line is kept,
 *     and a heredoc whose terminator never comes is lexed as commands (fail
 *     closed). Arithmetic `<<` is a shift, not a heredoc.
 */
function simpleCommands(cmd, arithmetic = false) {
  const lx = {
    cmd,
    arithmetic,
    i: 0,
    word: null,
    words: [],
    commands: [],
    heredocs: [],
    dropNext: false,
  };
  while (lx.i < cmd.length) step(lx);
  endCommand(lx);
  return lx.commands;
}

function endWord(lx) {
  if (lx.word !== null && !lx.dropNext) lx.words.push(lx.word);
  if (lx.word !== null) lx.dropNext = false;
  lx.word = null;
}

function endCommand(lx) {
  endWord(lx);
  lx.dropNext = false;
  if (lx.words.length) lx.commands.push(lx.words);
  lx.words = [];
}

const append = (lx, text) => {
  lx.word = (lx.word ?? '') + text;
};

function step(lx) {
  const { cmd, i } = lx;
  const c = cmd[i];
  if (c === "'") return singleQuoted(lx);
  if (c === '"') return doubleQuoted(lx, i + 1);
  if (c === '\\') return escaped(lx);
  if (c === '$' || c === '`') return dollarOrBacktick(lx);
  if (c === '#' && lx.word === null) return comment(lx);
  if (c === '\n') return newline(lx);
  if (cmd.startsWith('((', i) && lx.word === null) return arithmeticCommand(lx);
  if (cmd.startsWith('<<<', i)) return redirect(lx, 3);
  if (cmd.startsWith('<<', i) && !lx.arithmetic) return heredoc(lx);
  const op = REDIRECT.exec(cmd.slice(i, i + 3));
  if (op) return redirect(lx, op[0].length);
  lx.i++;
  if (';&|()'.includes(c)) return endCommand(lx);
  if (c === ' ' || c === '\t') return endWord(lx);
  append(lx, c);
}

// `&>` before the `&` separator; `>&`/`<&` take an fd (or `-`) as target.
const REDIRECT = /^(?:&>>|&>|>>|>&|<&|>\||<>|>|<)/;

function redirect(lx, length) {
  const op = lx.cmd.slice(lx.i, lx.i + length);
  // `2>file`: an all-digit word right before the operator is its fd.
  if (lx.word !== null && /^\d+$/.test(lx.word)) lx.word = null;
  else endWord(lx);
  lx.i += length;
  if (op.endsWith('&')) {
    const fd = /^[ \t]*(?:\d+|-)(?=[\s;&|()<>]|$)/.exec(lx.cmd.slice(lx.i));
    if (fd) {
      lx.i += fd[0].length;
      return;
    }
  }
  lx.dropNext = true;
}

/** `$(`, `$((`, `$'`, `$"` and backticks; a bare `$` is literal. */
function dollarOrBacktick(lx) {
  const { cmd, i } = lx;
  if (cmd[i] === '`' || cmd.startsWith('$(', i)) {
    lx.i = substitution(lx, i);
    return append(lx, '$()');
  }
  if (cmd.startsWith("$'", i)) return ansiC(lx);
  if (cmd.startsWith('$"', i)) return doubleQuoted(lx, i + 2);
  lx.i++;
  append(lx, '$');
}

/**
 * Lex the substitution opening at `at` (`$(`, `$((` or a backtick) into its
 * own commands and return the index just past its close.
 */
function substitution(lx, at) {
  const { cmd } = lx;
  if (cmd[at] === '`') {
    let j = at + 1;
    while (j < cmd.length && cmd[j] !== '`') j += cmd[j] === '\\' ? 2 : 1;
    lx.commands.push(...simpleCommands(cmd.slice(at + 1, j)));
    return j + 1;
  }
  const arith = cmd.startsWith('$((', at);
  const open = arith ? 3 : 2;
  // `close` is the paren that balances: for `$((`, the second of `))`.
  const close = matchingClose(cmd, at + open, arith ? 2 : 1);
  const inner = cmd.slice(at + open, arith ? close - 1 : close);
  lx.commands.push(...simpleCommands(inner, arith));
  return close + 1;
}

/** `(( expr ))`: arithmetic, so `<<` inside is a shift. */
function arithmeticCommand(lx) {
  endCommand(lx);
  const close = matchingClose(lx.cmd, lx.i + 2, 2);
  lx.commands.push(...simpleCommands(lx.cmd.slice(lx.i + 2, close - 1), true));
  lx.i = close + 1;
}

/** Index of the `)` that brings `depth` open parens to zero, skipping quotes. */
function matchingClose(cmd, from, depth) {
  for (let j = from; j < cmd.length; j++) {
    const c = cmd[j];
    if (c === '\\') j++;
    else if (c === "'" || c === '"') j = quoteEnd(cmd, j);
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return j;
  }
  return cmd.length;
}

/** Index of the quote closing the one at `at`. */
function quoteEnd(cmd, at) {
  const q = cmd[at];
  let j = at + 1;
  while (j < cmd.length && cmd[j] !== q)
    j += q === '"' && cmd[j] === '\\' ? 2 : 1;
  return j;
}

function singleQuoted(lx) {
  const end = quoteEnd(lx.cmd, lx.i);
  append(lx, lx.cmd.slice(lx.i + 1, end));
  lx.i = end + 1;
}

/** A double-quoted string starting after its quote at `from`. */
function doubleQuoted(lx, from) {
  const { cmd } = lx;
  let out = '';
  let j = from;
  while (j < cmd.length && cmd[j] !== '"') {
    if (cmd[j] === '`' || cmd.startsWith('$(', j)) {
      j = substitution(lx, j);
      out += '$()';
    } else if (cmd[j] === '\\' && cmd[j + 1] === '\n') {
      j += 2;
    } else if (cmd[j] === '\\' && '$`"\\'.includes(cmd[j + 1] ?? '')) {
      out += cmd[j + 1];
      j += 2;
    } else {
      out += cmd[j++];
    }
  }
  append(lx, out);
  lx.i = j + 1;
}

const ANSI_SIMPLE = {
  a: '\x07',
  b: '\b',
  e: '\x1b',
  E: '\x1b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};

/** `$'...'`: decode the ANSI-C escapes bash decodes. */
function ansiC(lx) {
  const { cmd } = lx;
  let out = '';
  let j = lx.i + 2;
  while (j < cmd.length && cmd[j] !== "'") {
    if (cmd[j] !== '\\') {
      out += cmd[j++];
      continue;
    }
    const m =
      /^\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|([0-7]{1,3})|(.))/s.exec(
        cmd.slice(j, j + 10),
      );
    if (!m) {
      out += '\\'; // a trailing backslash is literal
      j++;
      continue;
    }
    const [all, hex, u4, u8, oct, ch] = m;
    if (hex || u4 || u8)
      out += String.fromCodePoint(parseInt(hex ?? u4 ?? u8, 16));
    else if (oct) out += String.fromCharCode(parseInt(oct, 8));
    else out += ANSI_SIMPLE[ch] ?? ch;
    j += all.length;
  }
  append(lx, out);
  lx.i = j + 1;
}

function escaped(lx) {
  const next = lx.cmd[lx.i + 1];
  if (next !== undefined && next !== '\n') append(lx, next);
  lx.i += 2;
}

function comment(lx) {
  const end = lx.cmd.indexOf('\n', lx.i);
  lx.i = end === -1 ? lx.cmd.length : end;
}

/** A newline ends the command, then any pending heredoc bodies are skipped. */
function newline(lx) {
  lx.i++;
  endCommand(lx);
  for (const { tag, tabs } of lx.heredocs.splice(0)) skipHeredoc(lx, tag, tabs);
}

/** Skip one body up to its terminator; with no terminator, skip nothing. */
function skipHeredoc(lx, tag, tabs) {
  let j = lx.i;
  while (j < lx.cmd.length) {
    const end = lx.cmd.indexOf('\n', j);
    const stop = end === -1 ? lx.cmd.length : end;
    const line = lx.cmd.slice(j, stop);
    j = stop + 1;
    if ((tabs ? line.replace(/^\t+/, '') : line) === tag) {
      lx.i = j;
      return;
    }
  }
}

/** `<<TAG` / `<<-TAG`: record the terminator; the opener line continues. */
function heredoc(lx) {
  endWord(lx);
  lx.i += 2;
  const tabs = lx.cmd[lx.i] === '-';
  if (tabs) lx.i++;
  while (lx.cmd[lx.i] === ' ' || lx.cmd[lx.i] === '\t') lx.i++;
  const saved = lx.word;
  lx.word = null;
  while (lx.i < lx.cmd.length && !' \t\n;&|()<>'.includes(lx.cmd[lx.i]))
    step(lx);
  lx.heredocs.push({ tag: lx.word ?? '', tabs });
  lx.word = saved;
}

// Git global options that take the next word as their value.
const GIT_VALUE_GLOBALS = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--attr-source',
]);

/**
 * The words after `commit` for every way `words` can read as a git commit.
 * Every `git` word is a candidate, so a wrapper whose own value is `git`
 * (`sudo -u git git commit`) cannot hide the real one.
 */
function commitArgLists(words) {
  const lists = [];
  words.forEach((w, at) => {
    if (w !== 'git' && !w.endsWith('/git')) return;
    for (let i = at + 1; i < words.length; i++) {
      if (GIT_VALUE_GLOBALS.has(words[i])) i++;
      else if (!words[i].startsWith('-')) {
        if (words[i] === 'commit') lists.push(words.slice(i + 1));
        return;
      }
    }
  });
  return lists;
}

// harness-ignore SEC-AGT-006: definitional — the flag the hook detects.
const BYPASS_FLAG = '--no-' + 'verify';
// git resolves a unique long-option prefix; `--no-ver` is still ambiguous
// with `--no-verbose`, so `--no-veri` is the shortest that means the flag.
const MIN_ABBREV = '--no-veri'.length;
// Short options whose value is the rest of the word, or else the next word.
const SHORT_WITH_VALUE = new Set(['m', 'F', 'c', 'C', 't']);
// Short options whose optional value can only be attached.
const SHORT_ATTACHED_VALUE = new Set(['u', 'S']);
const LONG_WITH_VALUE = new Set([
  '--message',
  '--file',
  '--author',
  '--date',
  '--template',
  '--reuse-message',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--cleanup',
  '--trailer',
  '--pathspec-from-file',
]);

/** Read one `-xyz` cluster: does it hold `-n`, and is the next word a value? */
function shortCluster(word) {
  for (let k = 1; k < word.length; k++) {
    const ch = word[k];
    if (ch === 'n') return { bypass: true, takesNext: false };
    if (SHORT_WITH_VALUE.has(ch))
      return { bypass: false, takesNext: k === word.length - 1 };
    if (SHORT_ATTACHED_VALUE.has(ch)) break;
  }
  return { bypass: false, takesNext: false };
}

function commitBypasses(args) {
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (w === '--') return false;
    if (w.startsWith('--')) {
      if (w.length >= MIN_ABBREV && BYPASS_FLAG.startsWith(w)) return true;
      if (LONG_WITH_VALUE.has(w)) i++;
    } else if (/^-[^-]/.test(w)) {
      const r = shortCluster(w);
      if (r.bypass) return true;
      if (r.takesNext) i++;
    }
  }
  return false;
}

/**
 * Block on the precise reading, or, for a command a static reader cannot
 * follow exactly, on a loose one. A scanner error blocks too: it must never
 * be a way past the hook.
 */
// A commit command is a few KiB at most. Past this the scanners' worst cases
// (deep substitution nesting) could outrun the hook timeout, and a timed-out
// hook does not block, so an oversized command that mentions commit fails
// closed instead.
const MAX_COMMAND = 16 * 1024;

function bypassOrUnreadable(command) {
  if (command.length > MAX_COMMAND) return /commit/.test(deQuote(command));
  try {
    return (
      containsHookBypass(command) ||
      ((UNMODELLED.test(command) || carriesCommit(command)) &&
        looseBypass(command))
    );
  } catch {
    return true;
  }
}

/**
 * Does any lexed word itself contain `git ... commit`? Such a word is a
 * command string something may run (`python3 -c`, `ssh host '...'`), so the
 * loose scan applies whatever the command name is.
 */
function carriesCommit(command) {
  return simpleCommands(command).some((words) => {
    if (TEXT_ONLY_COMMANDS.has(words[0])) return false;
    return words.some(
      (w, i) =>
        /\bgit\b[\s\S]*\bcommit\b/.test(w) &&
        !MESSAGE_OPTIONS.has(words[i - 1]) &&
        !/^-m./.test(w),
    );
  });
}

// Words that are only ever text, never run: what echo prints, a commit message.
const TEXT_ONLY_COMMANDS = new Set(['echo', 'printf']);
const MESSAGE_OPTIONS = new Set(['-m', '--message', '-F', '--file']);

// Constructs where the word parser's reading could differ from bash's:
// substitutions, process substitution, heredocs, ANSI-C quoting, and anything
// that runs a string as a command. For these the loose scan also applies.
const UNMODELLED =
  /\$\(|`|[<>]\(|<<|\$['"]|\b(?:eval|case|source|xargs|(?:ba|z|da|k)?sh)\b/;

// A heredoc body is inert text (a commit message, a file) unless bash expands
// a substitution in it: a quoted delimiter never expands, and an unquoted
// body runs nothing without `$(` or a backtick. Inert bodies are the one
// thing the loose scan ignores. Each opener is resolved with one forward
// search, and past MAX_HEREDOCS the command fails closed, so this stays linear.
const HEREDOC_OPENER = /(?<!<)<<(?!<)-?[ \t]*(['"]?)(\w+)\1[^\n]*\n/g;
const MAX_HEREDOCS = 32;

// Anything that runs text it is fed: with one of these in the command, no
// heredoc body is inert (`bash <<'EOF'`, `cat <<'EOF' | sh`).
const CONSUMER =
  /\b(?:(?:ba|z|da|k|fi)?sh|eval|source|xargs|exec|env|ssh|python\d*(?:\.\d+)?|node|perl|ruby|php|deno|bun)\b/;

function stripInertHeredocs(text) {
  if (CONSUMER.test(text)) return text;
  let out = '';
  let from = 0;
  let seen = 0;
  HEREDOC_OPENER.lastIndex = 0;
  for (let m; (m = HEREDOC_OPENER.exec(text));) {
    if (++seen > MAX_HEREDOCS) throw new Error('too many heredocs');
    const [opener, quote, tag] = m;
    const bodyStart = m.index + opener.length;
    const end = new RegExp(String.raw`(?:^|\n)\t*${tag}(?=\n|$)`, 'g');
    end.lastIndex = bodyStart - 1;
    const close = end.exec(text);
    if (!close) break; // unterminated: keep the rest, fail closed
    const body = text.slice(bodyStart, close.index);
    const inert = quote || !/\$\(|`/.test(body);
    out += text.slice(from, inert ? bodyStart : close.index);
    from = close.index;
    HEREDOC_OPENER.lastIndex = close.index + close[0].length;
  }
  return out + text.slice(from);
}

// No constraint on what follows: `-n1`, `-nm"x"` and `--no-veri=` all count.
const FLAG_TOKEN = /(?:^|[\s;&|()`<>=])(?:-[a-zA-Z]*n|--no-veri)/;

/**
 * `git ... commit ... <any -n cluster or --no-veri...>` on de-quoted text.
 * Linear: the first `git`, the first `commit` after it, then one token search
 * (a lazy `git.*?commit.*?flag` pattern was cubic on repeated `git commit`).
 */
function looseBypass(command) {
  const text = deQuote(stripInertHeredocs(command));
  const git = text.search(/\bgit\b/);
  if (git === -1) return false;
  const rest = text.slice(git);
  const commit = rest.search(/\bcommit\b/);
  return commit !== -1 && FLAG_TOKEN.test(rest.slice(commit + 6));
}

/** Drop line continuations, decode `\x`/octal escapes, then remove quoting. */
function deQuote(text) {
  return text
    .replace(/\\\n/g, '')
    .replace(/\\x([0-9a-fA-F]{1,2})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    )
    .replace(/\\([0-7]{1,3})/g, (_, o) =>
      String.fromCharCode(parseInt(o, 8) & 0xff),
    )
    .replace(/[\\'"]/g, '');
}

function containsHookBypass(command) {
  return simpleCommands(command).some((words) =>
    commitArgLists(words).some(commitBypasses),
  );
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf-8');
}

async function main() {
  // No dedup with harness's block-no-verify.js (#1974). This hook BLOCKS, and
  // nothing in the project tree can prove a trusted enforcement path exists:
  // a settings entry plus a no-op hook file is as easy to write as the real
  // thing. A doubled BLOCKED message is harmless; a missing one is the bug.

  let raw;
  try {
    raw = await readStdin();
  } catch {
    process.exit(0);
  }
  if (!raw.trim()) process.exit(0);

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  try {
    const command = data?.tool_input?.command ?? '';
    if (typeof command !== 'string') process.exit(0);

    if (bypassOrUnreadable(command)) {
      process.stderr.write(
        // harness-ignore SEC-AGT-006: definitional — the block message text.
        'BLOCKED: --no-verify flag detected, or a command too complex to rule it ' +
          'out (run a commit on its own). Hooks must not be bypassed.\n',
      );
      process.exit(2);
    }
    process.exit(0);
  } catch {
    process.exit(0);
  }
}

main();
