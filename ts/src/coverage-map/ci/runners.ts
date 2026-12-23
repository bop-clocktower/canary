/**
 * Which test files a runner command reaches (wildcat D5, `wired`; ADR 0056).
 * A stated proxy: a command runs a test file when the runner's family
 * matches the file's (`familyOf`) and the file sits under the command's
 * scope: its path-like arguments, else its `--config` file's directory
 * (Playwright: the config's literal `testDir`), else the directory it runs
 * in. Runner include/exclude globs are not read, so `vitest run` at a
 * package root claims every unit file under it.
 */
import { posix } from 'node:path';

import { familyOf, type Family } from '../depth.js';
import { joinDir, type Command } from './shell.js';

export interface Scoped {
  family: Family;
  /** Repo-relative directories (or files) the command reaches. */
  scopes: string[];
  /** `<workflow>#<job>` that runs it. */
  job: string;
}

type Read = (rel: string) => string | null;

const RUNNERS: ReadonlyMap<string, Family> = new Map<string, Family>([
  ['vitest', 'js-unit'],
  ['jest', 'js-unit'],
  ['mocha', 'js-unit'],
  ['ava', 'js-unit'],
  ['bun test', 'js-unit'],
  ['playwright test', 'playwright'],
  ['cypress run', 'cypress'],
  ['newman run', 'newman'],
  ['k6 run', 'k6'],
  ['maestro test', 'maestro'],
  ['detox test', 'device-js'],
  ['wdio', 'device-js'],
  ['pytest', 'pytest'],
  ['python -m pytest', 'pytest'],
  ['python3 -m pytest', 'pytest'],
]);
/** Options whose value must not be read as a scope. */
const VALUE_FLAGS: ReadonlySet<string> = new Set(
  (
    '--outputFile --output-file -o --output --shard --reporter --project ' +
    '-g --grep -t --testNamePattern --globalSetup'
  ).split(' '),
);
const CONFIG_FLAGS: ReadonlySet<string> = new Set(['-c', '--config']);
const PW_CONFIGS = [
  'playwright.config.ts',
  'playwright.config.js',
  'playwright.config.mjs',
  'playwright.config.mts',
  'playwright.config.cjs',
];
const TEST_DIR = /\btestDir\s*:\s*['"`]([^'"`$]+)['"`]/;

interface Scan {
  paths: string[];
  config: string | null;
}

/** The command as a runner with its scopes, or null when it runs none. */
export function scoped(
  cmd: Command,
  job: string,
  files: ReadonlySet<string>,
  read: Read,
): Scoped | null {
  const head = [posix.basename(cmd.words[0] ?? ''), ...cmd.words.slice(1)];
  const n = [3, 2, 1].find((k) => RUNNERS.has(head.slice(0, k).join(' ')));
  const family =
    n === undefined ? undefined : RUNNERS.get(head.slice(0, n).join(' '));
  if (n === undefined || family === undefined) return null;
  const s = scan(head.slice(n));
  const config = s.config === null ? null : joinDir(cmd.dir, s.config);
  const paths = s.paths.map((p) => joinDir(cmd.dir, globBase(p)));
  const scopes =
    paths.length > 0
      ? paths
      : [defaultScope(family, cmd.dir, config, files, read)];
  return { family, scopes, job };
}

function scan(args: readonly string[]): Scan {
  const out: Scan = { paths: [], config: null };
  for (let i = 0; i < args.length; i += 1) i += scanWord(args, i, out);
  return out;
}

/** Records one argument; returns 1 when it took the next as its value. */
function scanWord(args: readonly string[], i: number, out: Scan): number {
  const w = args[i] ?? '';
  if (w.startsWith('-')) return scanFlag(w, args[i + 1], out);
  if (/[/.*]/.test(w)) out.paths.push(w);
  return 0;
}

/** One option (`-c x`, `--config=x`); returns 1 when it takes `next`. */
function scanFlag(w: string, next: string | undefined, out: Scan): number {
  const [flag = '', value] = w.split('=', 2);
  if (CONFIG_FLAGS.has(flag)) out.config = value ?? next ?? null;
  const takes = CONFIG_FLAGS.has(flag) || VALUE_FLAGS.has(flag);
  return takes && value === undefined ? 1 : 0;
}

/** The directory part of a glob, before its first wildcard segment. */
function globBase(p: string): string {
  const parts = p.split('/');
  const at = parts.findIndex((s) => s.includes('*'));
  return at === -1 ? p : parts.slice(0, at).join('/') || '.';
}

function defaultScope(
  family: Family,
  dir: string,
  config: string | null,
  files: ReadonlySet<string>,
  read: Read,
): string {
  const base = config === null ? dir : posix.dirname(config);
  if (family !== 'playwright') return base;
  return playwrightDir(dir, config, files, read) ?? base;
}

/** Playwright's literal `testDir`, against its config's directory, or null. */
function playwrightDir(
  dir: string,
  config: string | null,
  files: ReadonlySet<string>,
  read: Read,
): string | null {
  const found = PW_CONFIGS.map((c) => joinDir(dir, c)).find((c) =>
    files.has(c),
  );
  const file = config ?? found ?? null;
  if (file === null) return null;
  const m = TEST_DIR.exec(read(file) ?? '');
  return m?.[1] === undefined ? null : joinDir(posix.dirname(file), m[1]);
}

/** The job that runs `file`: same family, file under one of its scopes. */
export function wiredBy(
  file: string,
  text: string | null,
  runs: readonly Scoped[],
): string | null {
  const family = familyOf(file, text);
  const covers = (s: string): boolean =>
    s === '.' || file === s || file.startsWith(`${s}/`);
  const by = runs.find((r) => r.family === family && r.scopes.some(covers));
  return by === undefined ? null : by.job;
}
