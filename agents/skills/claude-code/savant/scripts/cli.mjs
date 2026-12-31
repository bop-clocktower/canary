#!/usr/bin/env node
// Starts canary-savant. The code is in main.mjs.
//
// `npx skills add` copies only this folder, without the shared code main.mjs
// imports (#2194). Then this runs the published CLI's copy instead. Every skill
// needs its own starter, because nothing outside the folder is there to share.

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SKILL = 'canary-savant';
const PACKAGE = 'canary-test-cli@latest';
const NOTE = `${SKILL}: running the published copy from ${PACKAGE}`;
const NO_NPX = `${SKILL}: could not start npx. Install the CLI: npm install -g ${PACKAGE}`;

const complete = existsSync(
  new URL('../../../lib/hardening/output.mjs', import.meta.url),
);
/** @type {typeof import('./main.mjs')} */
const skill = complete ? await import('./main.mjs') : null;

export const SCHEMA_VERSION = skill?.SCHEMA_VERSION;
export const CLI_SPEC = skill?.CLI_SPEC;
export const renderConfirm = skill?.renderConfirm;
export const main = skill?.main;

function runPublished(argv) {
  console.error(NOTE);
  const args = ['-y', '-p', PACKAGE, 'canary', 'skills', 'run', SKILL];
  args.push('--allow-executable-skills', '--', ...argv);
  // Windows can't start npx.cmd without a shell, so run its script.
  const npx = path.join(
    path.dirname(process.execPath),
    'node_modules/npm/bin/npx-cli.js',
  );
  const run =
    process.platform === 'win32'
      ? spawnSync(process.execPath, [npx, ...args], { stdio: 'inherit' })
      : spawnSync('npx', args, { stdio: 'inherit' });
  if (run.error) console.error(NO_NPX);
  return run.status ?? 1;
}

const entry = process.argv[1];
if (
  entry &&
  existsSync(entry) &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  const argv = process.argv.slice(2);
  // Not process.exit(): it cuts off output still in the pipe (#791).
  process.exitCode = skill ? await skill.main(argv) : runPublished(argv);
}
