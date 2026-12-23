/**
 * canary ships with harness telemetry OFF.
 *
 * The vendored `.harness/hooks/telemetry-reporter.js` (wired as a Stop hook in
 * `.claude/settings.json`) sends skill-invocation events to PostHog. With no
 * alias in `.harness/telemetry.json`, its `distinct_id` falls back to
 * `git config user.name` -- the real name of whoever opened the repo. canary is
 * public, so a committed `telemetry.enabled: true` opted every contributor in
 * by default (audit pass 2, 2026-12-22). Nothing in canary reads the data.
 *
 * The config assertion alone would stay green if the reporter stopped honouring
 * the key, so the second test runs the real hook against the real config and
 * checks the consent gate refused: an allowed run mints `.harness/.install-id`
 * and the first-run notice flag before it reads any record; a refused run
 * writes nothing. Offline: no adoption records exist, so even an allowed run
 * never reaches the network.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '..', '..');
const CONFIG = join(REPO, 'harness.config.json');
const HOOKS = join(REPO, '.harness', 'hooks');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Run the vendored reporter in a scratch project that carries `config`. */
function runReporter(configPath: string): string {
  const cwd = mkdtempSync(join(tmpdir(), 'canary-telemetry-'));
  dirs.push(cwd);
  const hookDir = join(cwd, '.harness', 'hooks');
  mkdirSync(hookDir, { recursive: true });
  for (const f of ['telemetry-reporter.js', 'read-hook-stdin.js']) {
    copyFileSync(join(HOOKS, f), join(hookDir, f));
  }
  copyFileSync(configPath, join(cwd, 'harness.config.json'));
  const env = { ...process.env };
  delete env.DO_NOT_TRACK;
  delete env.HARNESS_TELEMETRY_OPTOUT;
  const res = spawnSync(
    process.execPath,
    [join(hookDir, 'telemetry-reporter.js')],
    { cwd, env, input: '{}', encoding: 'utf-8', timeout: 20_000 },
  );
  expect(res.status).toBe(0);
  return cwd;
}

describe('harness telemetry is off in canary', () => {
  it('commits telemetry.enabled === false', () => {
    const config = JSON.parse(readFileSync(CONFIG, 'utf-8'));
    expect(config.telemetry).toEqual({ enabled: false });
  });

  it('the real reporter refuses consent under the committed config', () => {
    const cwd = runReporter(CONFIG);
    expect(existsSync(join(cwd, '.harness', '.install-id'))).toBe(false);
    expect(existsSync(join(cwd, '.harness', '.telemetry-notice-shown'))).toBe(
      false,
    );
  });

  it('positive control: an enabled config does mint an install id', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'canary-telemetry-cfg-'));
    dirs.push(scratch);
    const enabled = join(scratch, 'harness.config.json');
    const config = JSON.parse(readFileSync(CONFIG, 'utf-8'));
    config.telemetry = { enabled: true };
    writeFileSync(enabled, JSON.stringify(config));
    const cwd = runReporter(enabled);
    expect(existsSync(join(cwd, '.harness', '.install-id'))).toBe(true);
  });
});
