/**
 * A workflow `run:` script as the commands it runs (wildcat D5, `wired`).
 * Shallow on purpose: newlines, `&&`, `||`, `;` and `|` split commands;
 * `cd <dir>` moves the directory for the rest of the script; leading
 * `NAME=value` assignments and wrappers (`npx`, `pnpm exec`, `xvfb-run`,
 * ...) are dropped so the runner is the first word. What it cannot follow
 * (a `$VAR` directory, a subshell, a `;` inside quotes) matches no runner,
 * so the cell stays at `files`: an under-claim, never a false `wired`.
 */
import { posix } from 'node:path';

export interface Command {
  words: string[];
  /** Repo-relative directory the command runs in (`.` for the root). */
  dir: string;
}

const SEPARATORS = /\r?\n|&&|\|\||;|\|/;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const WRAPPERS: ReadonlySet<string> = new Set([
  'npx',
  'bunx',
  'xvfb-run',
  'env',
  'time',
  'sudo',
  'exec',
  'command',
]);
/** Two-word wrappers: the tool and the subcommand that runs a binary. */
const PAIRS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['pnpm', new Set(['exec', 'dlx'])],
  ['yarn', new Set(['exec', 'dlx'])],
  ['npm', new Set(['exec'])],
  ['bun', new Set(['x'])],
]);
/** `$GITHUB_WORKSPACE` or `${{ github.workspace }}`: the checkout root. */
const WORKSPACE =
  /^(?:\$\{?GITHUB_WORKSPACE\}?|\$\{\{\s*github\.workspace\s*\}\})(?:\/|$)/;

export function commandsOf(run: string, dir: string): Command[] {
  let cwd = dir;
  const out: Command[] = [];
  for (const part of run.replace(/\\\r?\n/g, ' ').split(SEPARATORS)) {
    const words = stripWrappers(wordsOf(part));
    if (words[0] === 'cd') {
      cwd = joinDir(cwd, words[1] ?? '.');
      continue;
    }
    if (words.length > 0) out.push({ words, dir: cwd });
  }
  return out;
}

const wordsOf = (part: string): string[] =>
  part
    .trim()
    .split(/\s+/)
    .filter((w) => w !== '')
    .map((w) => w.replace(/^(['"])(.*)\1$/, '$2'));

function stripWrappers(words: string[]): string[] {
  let rest = dropWhile(words, isAssignment);
  let width = wrapperWidth(rest);
  while (width > 0) {
    rest = dropWhile(dropWhile(rest.slice(width), isFlag), isAssignment);
    width = wrapperWidth(rest);
  }
  return rest;
}

const isAssignment = (w: string): boolean => ASSIGNMENT.test(w);
const isFlag = (w: string): boolean => w.startsWith('-');

function dropWhile(words: string[], drop: (w: string) => boolean): string[] {
  const i = words.findIndex((w) => !drop(w));
  return i === -1 ? [] : words.slice(i);
}

/** How many words the wrapper at the front takes: 1, 2, or 0 for none. */
function wrapperWidth(words: readonly string[]): number {
  const [first = '', second = ''] = words;
  if (WRAPPERS.has(first)) return 1;
  return PAIRS.get(first)?.has(second) === true ? 2 : 0;
}

/**
 * `sub` resolved against `base`, repo-relative with `/`. A path from the
 * checkout root (`$GITHUB_WORKSPACE/apps/web`) restarts at `.`. An absolute
 * path, or one holding another variable, is returned as written, so it
 * matches no package and no test file.
 */
export function joinDir(base: string, sub: string): string {
  const fromRoot = WORKSPACE.test(sub);
  const rel = sub.replace(WORKSPACE, '');
  if (rel.startsWith('/') || rel.includes('$')) return rel;
  const joined = posix.normalize(posix.join(fromRoot ? '.' : base, rel));
  return joined.replace(/\/+$/, '') || '.';
}
