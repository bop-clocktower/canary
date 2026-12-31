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

/** The script's stdout. Its findings never set the exit code without a flag. */
export function runScript(
  script: string,
  path: string,
  timeout: number,
): string {
  const res = spawnSync(process.execPath, [script, '--json', '--', path], {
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
  if (res.status !== 0) {
    const how = res.signal ?? `exit code ${res.status}`;
    throw new Error(`it stopped with ${how}. ${reasonIn(res.stderr)}`.trim());
  }
  return res.stdout;
}
