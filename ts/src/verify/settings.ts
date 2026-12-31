/** The `verify` block of `.canary/coverage.json`: how the tests are run. */

import { isRanAgainst, type RanAgainst } from '../core/ran-against.js';
import { globError } from '../coverage-map/glob.js';
import { isObj } from '../coverage-map/json.js';

const DEFAULT_MINUTES = 10;

export interface Settings {
  /** The program and its arguments, never a shell string. */
  command: string[];
  report: string;
  /** Null when the config doesn't say. */
  ranAgainst: RanAgainst | null;
  /** Names of environment variables, never their values. */
  env: string[];
  minutes: number;
  unrelated: string[];
}

type Say = (problem: string) => void;

const filled = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');
const isCommand = (v: unknown): v is string[] => isStrings(v) && filled(v[0]);
const isMinutes = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;
const isLabel = (v: unknown): v is RanAgainst | null =>
  v === null || isRanAgainst(v);

const PROBLEM: Record<keyof Settings, string> = {
  command:
    'must be a list: the program, then each argument, like ["npx", "playwright", "test"]',
  report: 'must be the path of the results file the command writes',
  ranAgainst: 'must be "live", "fake-backend" or "mocked"',
  env: 'must be a list of environment variable names',
  minutes: 'must be a number above zero',
  unrelated: 'must be a list of globs',
};

/** Null when there is no block, or when it isn't an object. */
export function readSettings(raw: unknown, say: Say): Settings | null {
  if (raw === undefined) return null;
  if (!isObj(raw)) {
    say('"verify" must be an object');
    return null;
  }
  const { ranAgainst = null, env = [], unrelated = [] } = raw;
  const { command, report, minutes = DEFAULT_MINUTES } = raw;
  const field = <T>(
    key: keyof Settings,
    value: unknown,
    ok: (v: unknown) => v is T,
    fallback: T,
  ): T => {
    if (ok(value)) return value;
    say(`verify.${key} ${PROBLEM[key]}`);
    return fallback;
  };
  const settings: Settings = {
    command: field('command', command, isCommand, []),
    report: field('report', report, filled, ''),
    ranAgainst: field('ranAgainst', ranAgainst, isLabel, null),
    env: field('env', env, isStrings, []),
    minutes: field('minutes', minutes, isMinutes, DEFAULT_MINUTES),
    unrelated: field('unrelated', unrelated, isStrings, []),
  };
  checkEnv(settings.env, say);
  checkGlobs(settings.unrelated, say);
  return settings;
}

/** Never prints an entry: a wrong one may hold the secret itself. */
function checkEnv(env: readonly string[], say: Say): void {
  env.forEach((name, i) => {
    if (/^[A-Za-z_]\w*$/.test(name)) return;
    say(
      `verify.env[${i}] must be only the name of an environment variable, never its value`,
    );
  });
}

function checkGlobs(globs: readonly string[], say: Say): void {
  for (const glob of globs) {
    const why = globError(glob);
    if (why === null) continue;
    say(`verify.unrelated: unsupported glob "${glob}" (${why})`);
  }
}
