#!/usr/bin/env node
// Starts canary-savant. The code is in main.mjs.
//
// `npx skills add` copies only this folder, without the shared code main.mjs
// imports (#2194). Then this runs the published CLI's copy instead. Every skill
// needs its own starter, because nothing outside the folder is there to share.

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SKILL = 'canary-savant';
const PACKAGE = 'canary-test-cli@latest';
const NOTE = `${SKILL}: running the published copy from ${PACKAGE}`;
const NOT_RUN = `${SKILL}: could not get ${PACKAGE}, so nothing was checked. Install it: npm install -g ${PACKAGE}`;
const EXIT_NOT_RUN = 3;

const complete = existsSync(
  new URL('../../../lib/hardening/output.mjs', import.meta.url),
);
/** @type {typeof import('./main.mjs')} */
const skill = complete ? await import('./main.mjs') : null;

export const SCHEMA_VERSION = skill?.SCHEMA_VERSION;
export const CLI_SPEC = skill?.CLI_SPEC;
export const renderConfirm = skill?.renderConfirm;
export const main = skill?.main;

// npx only fetches the package and says where it is. Running the skill with
// `canary skills run` would let a .canary/skills folder in the current repo
// replace it, and starting npx here would read the repo's .npmrc.
function publishedCli() {
  const args = ['-y', '-p', PACKAGE, 'node', '-p', 'process.env.PATH'];
  // Windows can't start npx.cmd without a shell, so run its script.
  const npx = path.join(
    path.dirname(process.execPath),
    'node_modules/npm/bin/npx-cli.js',
  );
  const [command, first] =
    process.platform === 'win32' ? [process.execPath, [npx]] : ['npx', []];
  const run = spawnSync(command, [...first, ...args], {
    cwd: os.homedir(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (run.status !== 0) return undefined;
  return run.stdout
    .trim()
    .split(path.delimiter)
    .map((bin) => path.join(bin, '../canary-test-cli/agents/skills'))
    .filter((skills) =>
      existsSync(path.join(skills, 'lib/hardening/output.mjs')),
    )
    .map((skills) =>
      path.join(skills, 'claude-code', SKILL.slice(7), 'scripts/cli.mjs'),
    )
    .find((cli) => existsSync(cli));
}

function runPublished(argv) {
  console.error(NOTE);
  const cli = publishedCli();
  if (!cli) {
    console.error(NOT_RUN);
    return EXIT_NOT_RUN;
  }
  const run = spawnSync(process.execPath, [cli, ...argv], { stdio: 'inherit' });
  return run.status ?? EXIT_NOT_RUN;
}

const entry = process.argv[1];
if (
  entry &&
  existsSync(entry) &&
  realpathSync(entry) === realpathSync(new URL(import.meta.url))
) {
  const argv = process.argv.slice(2);
  // Not process.exit(): it cuts off output still in the pipe (#791).
  process.exitCode = skill ? await skill.main(argv) : runPublished(argv);
}
