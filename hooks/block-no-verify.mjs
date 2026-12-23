#!/usr/bin/env node
// block-no-verify.mjs — PreToolUse:Bash hook
// This hook exists to DETECT the bypass flag; every occurrence of the literal
// below is the detection pattern, not a bypass. Hence the SEC-AGT-006 waivers.
// harness-ignore SEC-AGT-006: definitional — this IS the detection pattern.
// Blocks git commands that use --no-verify to skip hooks.
// Exit codes: 0 = allow, 2 = block

// Strict by design (audit F6, CWE-693/184). The first version matched regexes
// over the command with quoted text DELETED, but bash passes a quoted word
// through unquoted, so `'--no-verify'`, `-anm`, `--no-veri` and a commit on a
// heredoc opener line all got through. A shell-word parser was tried next and
// abandoned after five review rounds: every bash construct it did not model
// (substitutions, heredocs fed to interpreters, `sh -c`, argv lists) was a
// new way past it. Bash cannot be read statically, so this check does not
// try. It normalises quoting the way bash would and then blocks whenever
// `git`, then `commit`, are followed anywhere by a bypass-looking token.
//
// That fails closed, and false positives are the accepted cost: `-n` in a
// later command of the same call (`git log -n 3`), or a commit message with a
// word such as ` -only`. Run the commit on its own, or take the message from
// a file. This is a guardrail against an agent, not a sandbox: variables,
// aliases and `-c core.hooksPath=` still get past any static reading of a
// command. CI re-runs every gate the hooks run, and that is the real control.

// `$'...'` escapes bash decodes, enough to rebuild a hidden flag or word.
const ANSI_ESCAPE =
  /\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|([0-7]{1,3}))/g;

function decodeEscape(_all, hex, u4, u8, oct) {
  if (oct) return String.fromCharCode(parseInt(oct, 8) & 0xff);
  const cp = parseInt(hex ?? u4 ?? u8, 16);
  return cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
}

/**
 * The readings of the command a check must cover, quoting gone. Where bash's
 * reading depends on context the check cannot see, every plausible reading is
 * kept: a backslash-newline joins words or separates them, and inside `$'...'`
 * a `\n` or `\t` is whitespace while outside it is a plain letter.
 */
function readings(command) {
  const base = command
    .replace(ANSI_ESCAPE, decodeEscape)
    .replace(/\$(?=['"])/g, '');
  return [
    base.replace(/\\\n/g, ''),
    base.replace(/\\\n/g, ' '),
    base.replace(/\\\n/g, '').replace(/\\(?:[abefnrtv]|c.)/g, ' '),
    base.replace(/\\\n/g, '').replace(/\\[abefnrtv]/g, ' '),
  ].map((text) => text.replace(/[\\'"]/g, ''));
}

// Brace expansion (`-{n,}`, `com{m,}it`, `-{m..n}`) can build any word, so
// each reading is also checked expanded. Every `{...}` group is expanded,
// even one bash would not (a `{ ...; }` group command, or one whose space was
// quoted): an expansion only adds readings, since the plain one is checked
// too. One budget of steps is shared by all readings; when it runs out the
// check fails closed, as it does for a command over MAX_COMMAND.
const BRACE_GROUP = /\{([^{}]*)\}/g;
const MAX_EXPANSION_STEPS = 1024;
const MAX_COMMAND = 64 * 1024;

/** The first `{a,b}` or `{a..c}` group at or after `from`. */
function firstExpandable(text, from) {
  BRACE_GROUP.lastIndex = from;
  for (let m; (m = BRACE_GROUP.exec(text));) {
    if (m[1].includes(',') || m[1].includes('..')) return m;
  }
  return null;
}

function braceAlternatives(inner) {
  if (inner.includes(',')) return inner.split(',');
  const [from, to] = inner.split('..');
  if (from?.length !== 1 || to?.length !== 1) return [inner];
  const lo = Math.min(from.charCodeAt(0), to.charCodeAt(0));
  const hi = Math.max(from.charCodeAt(0), to.charCodeAt(0));
  return Array.from({ length: hi - lo + 1 }, (_, k) =>
    String.fromCharCode(lo + k),
  );
}

function expandBraces(text, from, out, budget) {
  if (--budget.left < 0) throw new RangeError('too many expansions');
  const m = firstExpandable(text, from);
  if (!m) {
    out.push(text);
    return out;
  }
  const head = text.slice(0, m.index);
  const tail = text.slice(m.index + m[0].length);
  // An alternative holds no brace, so a group that the substitution creates
  // can start no earlier than the last `{` before it.
  const open = head.lastIndexOf('{');
  const next = open === -1 ? m.index : open;
  for (const alt of braceAlternatives(m[1]))
    expandBraces(head + alt + tail, next, out, budget);
  return out;
}

// A short-option cluster holding `n` (`-n`, `-anm`, `-n1`) or any prefix of
// the long flag git would accept (`--no-veri`; `--no-ver` is ambiguous with
// `--no-verbose`, so git rejects it). It must start a word: not inside one.
const BYPASS_TOKEN = /(?:^|[^\w-])(?:-[a-zA-Z]*n|--no-veri)/;

/**
 * Linear: the first `git`, the first `commit` after it, then one token
 * search. (A lazy `git.*?commit.*?flag` pattern was cubic on repeats.)
 */
function containsHookBypass(command) {
  if (command.length > MAX_COMMAND) throw new RangeError('command too long');
  // The plain reading always counts: an expansion adds readings, never
  // replaces one.
  const budget = { left: MAX_EXPANSION_STEPS };
  // A throw (budget spent) reaches bypassOrUnreadable, which blocks.
  return readings(command).some(
    (r) => bypassIn(r) || expandBraces(r, 0, [], budget).some(bypassIn),
  );
}

function bypassIn(text) {
  const git = text.search(/\bgit\b/);
  if (git === -1) return false;
  const rest = text.slice(git);
  const commit = rest.search(/\bcommit\b/);
  return commit !== -1 && BYPASS_TOKEN.test(rest.slice(commit + 6));
}

/** A failure inside the check must never be a way past it. */
function bypassOrUnreadable(command) {
  try {
    return containsHookBypass(command);
  } catch {
    return true;
  }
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
        'BLOCKED: --no-verify flag detected (or -n after git commit). Hooks must ' +
          'not be bypassed. If this is a false positive, run the commit on its ' +
          'own, or take the message from a file.\n',
      );
      process.exit(2);
    }
    process.exit(0);
  } catch {
    process.exit(0);
  }
}

main();
