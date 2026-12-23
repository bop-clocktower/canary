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

/**
 * Split `cmd` into simple commands, each a list of words with quotes removed.
 * Heredoc bodies are skipped, but the rest of the opener line is kept, since
 * bash still runs it. Command substitution and backticks start a new command.
 */
function simpleCommands(cmd) {
  const lx = { cmd, i: 0, word: null, words: [], commands: [], heredocs: [] };
  while (lx.i < cmd.length) step(lx);
  endCommand(lx);
  return lx.commands;
}

function endWord(lx) {
  if (lx.word !== null) lx.words.push(lx.word);
  lx.word = null;
}

function endCommand(lx) {
  endWord(lx);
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
  if (c === '"') return doubleQuoted(lx);
  if (c === '\\') return escaped(lx);
  if (c === '#' && lx.word === null) return comment(lx);
  if (c === '\n') return newline(lx);
  if (cmd.startsWith('<<', i) && !cmd.startsWith('<<<', i)) return heredoc(lx);
  if (cmd.startsWith('$(', i)) {
    lx.i += 2;
    return endCommand(lx);
  }
  if (';&|()`'.includes(c)) {
    lx.i++;
    return endCommand(lx);
  }
  lx.i++;
  if (' \t<>'.includes(c)) return endWord(lx);
  append(lx, c);
}

function singleQuoted(lx) {
  const end = lx.cmd.indexOf("'", lx.i + 1);
  const stop = end === -1 ? lx.cmd.length : end;
  append(lx, lx.cmd.slice(lx.i + 1, stop));
  lx.i = stop + 1;
}

function doubleQuoted(lx) {
  let out = '';
  let j = lx.i + 1;
  for (; j < lx.cmd.length && lx.cmd[j] !== '"'; j++) {
    if (lx.cmd[j] === '\\' && '$`"\\\n'.includes(lx.cmd[j + 1] ?? '')) j++;
    out += lx.cmd[j];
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
  for (const { tag, tabs } of lx.heredocs.splice(0)) {
    while (lx.i < lx.cmd.length) {
      const end = lx.cmd.indexOf('\n', lx.i);
      const stop = end === -1 ? lx.cmd.length : end;
      const line = lx.cmd.slice(lx.i, stop);
      lx.i = stop + 1;
      if ((tabs ? line.replace(/^\t+/, '') : line) === tag) break;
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
]);

/** The words after `commit` when `words` is a git commit, else null. */
function commitArgs(words) {
  let i = words.findIndex((w) => w === 'git' || w.endsWith('/git'));
  if (i === -1) return null;
  for (i++; i < words.length; i++) {
    const w = words[i];
    if (GIT_VALUE_GLOBALS.has(w)) i++;
    else if (!w.startsWith('-'))
      return w === 'commit' ? words.slice(i + 1) : null;
  }
  return null;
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

function containsHookBypass(command) {
  return simpleCommands(command).some((words) => {
    const args = commitArgs(words);
    return args !== null && commitBypasses(args);
  });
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

    if (containsHookBypass(command)) {
      process.stderr.write(
        // harness-ignore SEC-AGT-006: definitional — the block message text.
        'BLOCKED: --no-verify flag detected. Hooks must not be bypassed.\n',
      );
      process.exit(2);
    }
    process.exit(0);
  } catch {
    process.exit(0);
  }
}

main();
