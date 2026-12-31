/** Starts a skill script that ships with canary, for the detectors (ADR 0059). */

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundledSkillsDirFrom } from '../core/skill-registry.js';

/** A scan of 550 files takes about 2 seconds, so this only stops a hang. */
export const TIMEOUT_MS = 5 * 60_000;

/** The shipped copy only: a PR must not be able to swap its own check. */
export const shippedScript = (skill: string): string =>
  join(
    bundledSkillsDirFrom(dirname(fileURLToPath(import.meta.url))),
    'claude-code',
    skill,
    'scripts/cli.mjs',
  );

/** The line of a crash that says why, else the last thing it printed. */
function reasonIn(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.find((l) => /^\w*Error\b.*:/.test(l)) ?? lines.at(-1) ?? '';
}

/** A hook's `GIT_DIR` must not make the script read another repository. */
const envWithoutGit = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );

export interface ScriptOptions {
  timeout?: number | undefined;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Exit codes other than 0 that are an answer when it printed one. */
  answers?: number[];
}

/** The script's stdout. Any exit code that is not an answer is a throw. */
export function runScript(
  script: string,
  args: string[],
  { timeout = TIMEOUT_MS, cwd, env, answers = [] }: ScriptOptions = {},
): string {
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd,
    env: { ...envWithoutGit(), ...env },
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: Infinity,
    timeout,
    killSignal: 'SIGKILL',
  });
  if ((res.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT') {
    throw new Error(`it took longer than ${timeout / 1000} seconds`);
  }
  if (res.error) throw res.error;
  const answered = answers.includes(res.status ?? -1) && res.stdout !== '';
  if (res.status !== 0 && !answered) {
    const how = res.signal ?? `exit code ${res.status}`;
    throw new Error(`it stopped with ${how}. ${reasonIn(res.stderr)}`.trim());
  }
  return res.stdout;
}

export function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error('its output is not complete JSON');
  }
}
