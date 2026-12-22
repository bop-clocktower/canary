/**
 * Package scripts behind a CI command (wildcat D5, `wired`): `pnpm test`,
 * `npm run test:e2e`, `yarn workspace <name> test`, `turbo run test`, `lerna
 * run test` and `nx run-many -t test` expand to the scripts they run, in the
 * packages they select (turbo, lerna, `-r`: all but the root), until a runner
 * is reached. A missing script runs nothing; `pnpm <bin>`/`yarn <bin>` with no
 * such script runs the binary where `-C`/`--cwd` points, or in each package a
 * filter or `-r` selects. Expansion stops at MAX_DEPTH (self-calls end).
 */
import { parseJsonOrNull } from '../../core/fs-glob.js';
import { globToRegExp } from '../glob.js';
import { isObj } from '../json.js';
import { commandsOf, joinDir, type Command } from './shell.js';

export interface Pkg {
  dir: string;
  name: string | null;
  scripts: ReadonlyMap<string, string>;
}

interface Call {
  scripts: string[];
  targets: Pkg[];
  /** `pnpm vitest run`: the binary, where it runs, when no target has the script. */
  bare: Command[] | null;
}

interface Args {
  positional: string[];
  opts: Map<string, string | true>;
}

type Parser = (
  args: readonly string[],
  dir: string,
  pkgs: readonly Pkg[],
) => Call | null;

const MAX_DEPTH = 4;
/** Options that take a value, per tool, so the value is not read as a script. */
const VALUED = {
  npm: ['--prefix', '-w', '--workspace'],
  pnpm: ['-C', '--dir', '--filter', '-F'],
  yarn: ['--cwd'],
  turbo: ['--filter', '-F'],
  lerna: ['--scope'],
  nx: ['-t', '--target', '--targets', '-p', '--projects'],
} as const;
const NPM_TEST: ReadonlySet<string> = new Set(['test', 't', 'tst']);
const NPM_RUN: ReadonlySet<string> = new Set(['run', 'run-script', 'rr']);
const RUN_FORMS: ReadonlySet<string> = new Set(['run', 'test', 't']);
/** pnpm and yarn commands that are not scripts; any other first word is one. */
const BUILTINS: ReadonlySet<string> = new Set(
  (
    'install i add remove rm update up upgrade exec dlx publish pack link ' +
    'unlink audit outdated list ls why store rebuild prune fetch deploy ' +
    'patch config env setup dedupe licenses init create import bin root ' +
    'workspaces info cache npm plugin version node set constraints explain'
  ).split(' '),
);

/** Every package.json in the listing, as its directory, name and scripts. */
export function packagesOf(
  files: readonly string[],
  read: (rel: string) => string | null,
): Pkg[] {
  return files
    .filter((f) => f === 'package.json' || f.endsWith('/package.json'))
    .flatMap((f) => pkgAt(f, read(f)));
}

function pkgAt(file: string, text: string | null): Pkg[] {
  const raw = parseJsonOrNull(text);
  if (!isObj(raw)) return [];
  const entries = isObj(raw.scripts) ? Object.entries(raw.scripts) : [];
  const scripts = entries.filter(
    (e): e is [string, string] => typeof e[1] === 'string',
  );
  const dir =
    file === 'package.json' ? '.' : file.slice(0, -'/package.json'.length);
  const name = typeof raw.name === 'string' ? raw.name : null;
  return [{ dir, name, scripts: new Map(scripts) }];
}

/** `cmd`, with every package-script call replaced by the commands it runs. */
export function expand(
  cmd: Command,
  pkgs: readonly Pkg[],
  depth = 0,
): Command[] {
  const parser = PARSERS.get(cmd.words[0] ?? '');
  const call =
    parser === undefined || depth > MAX_DEPTH
      ? null
      : parser(cmd.words.slice(1), cmd.dir, pkgs);
  if (call === null) return [cmd];
  const found = call.targets.some((p) =>
    call.scripts.some((s) => p.scripts.has(s)),
  );
  if (!found && call.bare !== null) return call.bare;
  return call.targets.flatMap((p) =>
    call.scripts.flatMap((s) => scriptCommands(p, s, pkgs, depth)),
  );
}

function scriptCommands(
  p: Pkg,
  script: string,
  pkgs: readonly Pkg[],
  depth: number,
): Command[] {
  const body = p.scripts.get(script);
  if (body === undefined) return [];
  return commandsOf(body, p.dir).flatMap((c) => expand(c, pkgs, depth + 1));
}

function parseArgs(words: readonly string[], valued: readonly string[]): Args {
  const out: Args = { positional: [], opts: new Map() };
  for (let i = 0; i < words.length; i += 1)
    i += takeWord(words, i, valued, out);
  return out;
}

/** Records `words[i]`; returns 1 when it took the next word as its value. */
function takeWord(
  words: readonly string[],
  i: number,
  valued: readonly string[],
  out: Args,
): number {
  const w = words[i] ?? '';
  const eq = w.indexOf('=');
  if (w.startsWith('-') && eq > 0) {
    out.opts.set(w.slice(0, eq), w.slice(eq + 1));
    return 0;
  }
  if (valued.includes(w)) {
    out.opts.set(w, words[i + 1] ?? '');
    return 1;
  }
  if (w.startsWith('-')) out.opts.set(w, true);
  else out.positional.push(w);
  return 0;
}

function opt(a: Args, ...names: string[]): string | null {
  for (const n of names) {
    const v = a.opts.get(n);
    if (typeof v === 'string') return v;
  }
  return null;
}

const contains = (outer: string, inner: string): boolean =>
  outer === '.' || inner === outer || inner.startsWith(`${outer}/`);

/** Every package but the root, as turbo, lerna and `-r` select. */
const workspaceOf = (pkgs: readonly Pkg[]): Pkg[] =>
  pkgs.filter((p) => p.dir !== '.');

/** The nearest package at or above `dir`: where a bare `npm test` runs. */
function nearest(dir: string, pkgs: readonly Pkg[]): Pkg[] {
  return pkgs
    .filter((p) => contains(p.dir, dir))
    .sort((x, y) => y.dir.length - x.dir.length)
    .slice(0, 1);
}

/** Packages a filter selects: by name (globs allowed) or by path; none = all. */
function selected(f: string | null, dir: string, pkgs: readonly Pkg[]): Pkg[] {
  if (f === null) return workspaceOf(pkgs);
  const sel = f.replace(/^\.\.\.|\.\.\.$/g, '').replace(/^\{(.*)\}$/, '$1');
  const byName = globToRegExp(sel);
  const byPath = globToRegExp(joinDir(dir, sel));
  return workspaceOf(pkgs).filter(
    (p) => byName.test(p.name ?? '') || byPath.test(p.dir),
  );
}

const scriptCall = (
  script: string,
  targets: Pkg[],
  bare: Command[] | null = null,
): Call | null => (script === '' ? null : { scripts: [script], targets, bare });

const npmCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.npm);
  const [sub = '', name = ''] = a.positional;
  const script = NPM_TEST.has(sub) ? 'test' : NPM_RUN.has(sub) ? name : '';
  return scriptCall(script, npmTargets(a, dir, pkgs));
};

function npmTargets(a: Args, dir: string, pkgs: readonly Pkg[]): Pkg[] {
  if (a.opts.has('-ws') || a.opts.has('--workspaces')) return workspaceOf(pkgs);
  const ws = opt(a, '-w', '--workspace');
  if (ws !== null) return selected(ws, dir, pkgs);
  return nearest(joinDir(dir, opt(a, '--prefix') ?? '.'), pkgs);
}

/** `run <s>` and `test` run scripts; another non-builtin word is a script or a binary. */
function scriptName(sub: string, name: string): string {
  if (sub === 'run') return name;
  if (sub === 'test' || sub === 't') return 'test';
  return BUILTINS.has(sub) ? '' : sub;
}

/** The binary in each of `dirs`: the `-C`/`--cwd` base, or each selected package. */
const bareOf = (
  args: readonly string[],
  sub: string,
  dirs: readonly string[],
): Command[] | null => {
  const words = args.slice(args.indexOf(sub));
  return RUN_FORMS.has(sub) ? null : dirs.map((dir) => ({ words, dir }));
};

const pnpmCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.pnpm);
  const [sub = '', name = ''] = a.positional;
  const base = joinDir(dir, opt(a, '-C', '--dir') ?? '.');
  // A filter or -r runs a binary in each package it selects; else at the base.
  const picked = pnpmSelected(a, base, pkgs);
  const dirs = picked?.map((p) => p.dir) ?? [base];
  const targets = picked ?? nearest(base, pkgs);
  return scriptCall(scriptName(sub, name), targets, bareOf(args, sub, dirs));
};

/** The packages a filter or `-r` selects; null when neither is given. */
function pnpmSelected(a: Args, base: string, pkgs: readonly Pkg[]) {
  const filter = opt(a, '--filter', '-F');
  if (filter !== null) return selected(filter, base, pkgs);
  if (!a.opts.has('-r') && !a.opts.has('--recursive')) return null;
  return workspaceOf(pkgs).filter((p) => contains(base, p.dir));
}

const yarnCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.yarn);
  const [sub = '', ...rest] = a.positional;
  if (sub === 'workspace') return yarnWorkspace(rest, dir, pkgs);
  const base = joinDir(dir, opt(a, '--cwd') ?? '.');
  const bare = bareOf(args, sub, [base]);
  return scriptCall(scriptName(sub, rest[0] ?? ''), nearest(base, pkgs), bare);
};

/** `yarn workspace <name> [run] <script>`. */
const yarnWorkspace: Parser = (rest, dir, pkgs) => {
  const [name = '', sub = '', next = ''] = rest;
  return scriptCall(scriptName(sub, next), selected(name, dir, pkgs));
};

const bunCall: Parser = (args, dir, pkgs) => {
  const [sub = '', name = ''] = parseArgs(args, []).positional;
  return sub === 'run' ? scriptCall(name, nearest(dir, pkgs)) : null;
};

const turboCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.turbo);
  const scripts =
    a.positional[0] === 'run' ? a.positional.slice(1) : a.positional;
  const targets = selected(opt(a, '--filter', '-F'), dir, pkgs);
  return scripts.length === 0 ? null : { scripts, targets, bare: null };
};

const lernaCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.lerna);
  const [sub = '', script = ''] = a.positional;
  const targets = selected(opt(a, '--scope'), dir, pkgs);
  return sub === 'run' ? scriptCall(script, targets) : null;
};

const nxCall: Parser = (args, dir, pkgs) => {
  const a = parseArgs(args, VALUED.nx);
  const [sub = '', spec = ''] = a.positional;
  if (sub === 'run-many') return nxMany(a, dir, pkgs);
  const [project = '', target = ''] = spec.split(':');
  if (sub !== 'run') return null;
  return scriptCall(target, selected(project, dir, pkgs));
};

function nxMany(a: Args, dir: string, pkgs: readonly Pkg[]): Call | null {
  const target = opt(a, '-t', '--target', '--targets');
  const projects = opt(a, '-p', '--projects');
  if (target === null) return null;
  const targets =
    projects === null
      ? workspaceOf(pkgs)
      : projects.split(',').flatMap((p) => selected(p, dir, pkgs));
  return { scripts: target.split(','), targets, bare: null };
}

const PARSERS: ReadonlyMap<string, Parser> = new Map<string, Parser>([
  ['npm', npmCall],
  ['pnpm', pnpmCall],
  ['yarn', yarnCall],
  ['bun', bunCall],
  ['turbo', turboCall],
  ['lerna', lernaCall],
  ['nx', nxCall],
]);
