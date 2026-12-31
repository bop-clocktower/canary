/**
 * The sirens must never import Python from the directory they run in.
 *
 * `canary-session-siren.sh` is a user-level SessionStart hook, so it runs with
 * the cwd of EVERY repo the user opens (#1745). `python3 -c` and `python3 -`
 * both put the cwd first on `sys.path`, so a repo carrying a `json.py` ran its
 * own code the moment a session started there (CWE-427, uncontrolled search
 * path element). `python3 -I` (isolated mode) drops the cwd from `sys.path`
 * and ignores `PYTHON*` env and the user site, which is what the hooks need:
 * they only ever read a JSON file with the stdlib.
 *
 * The test plants a `json.py` that records its own import in a marker file,
 * runs each siren from that directory with the env set up so every python3
 * site is reached, and asserts the marker never appears.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reportAbstention } from './abstention-testkit.js';
import { stubNotifiers } from './support/siren-notifier-testkit.js';
import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = join(REPO_ROOT, 'hooks');

const HAVE_PYTHON = (() => {
  const r = spawnSync('python3', ['--version'], { encoding: 'utf-8' });
  return !r.error && r.status === 0;
})();
const RUNNABLE = process.platform !== 'win32' && HAVE_PYTHON;
if (!RUNNABLE) {
  reportAbstention(
    'siren python isolation',
    process.platform === 'win32'
      ? 'win32 has no bash sirens to run — the cwd-import guard (CWE-427) was not exercised on this run.'
      : 'python3 is not installed — the sirens were not run against a planted json.py, so the cwd-import guard (CWE-427) is unproven on this run.',
  );
}
const describeRunnable = RUNNABLE ? describe : describe.skip;

describeRunnable('sirens run python3 isolated from the session cwd', () => {
  let dir: string;
  let project: string;
  let marker: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'siren-isolation-'));
    project = join(dir, 'hostile-repo');
    marker = join(dir, 'PLANTED_JSON_RAN');
    mkdirSync(project, { recursive: true });
    // Shadows the stdlib json module for any python that searches the cwd.
    writeFileSync(
      join(project, 'json.py'),
      `import sys\nopen(${JSON.stringify(marker)}, 'a').write(repr(sys.argv) + '\\n')\n`,
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const markerText = () =>
    existsSync(marker) ? readFileSync(marker, 'utf-8') : '';

  it('canary-session-siren.sh never imports json.py from the repo it opens in', () => {
    const claude = join(dir, 'claude');
    mkdirSync(join(claude, 'plugins'), { recursive: true });
    // Installed (reaches the enabled check, :296) with a readable record
    // (reaches the version read, :358). No marketplace dir, so check 0 is
    // skipped and check 3 yields a finding, which reaches the emit (:182).
    writeFileSync(
      join(claude, 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          'canary@bop-clocktower': [
            { version: '1.0.0', gitCommitSha: 'a'.repeat(40) },
          ],
        },
      }),
    );
    writeFileSync(
      join(claude, 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'canary@bop-clocktower': true } }),
    );
    const r = runCapture('bash', [join(HOOKS, 'canary-session-siren.sh')], {
      cwd: project,
      env: {
        ...process.env,
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        CANARY_CLAUDE_DIR: claude,
        CANARY_MARKETPLACE_DIR: join(dir, 'no-marketplace'),
        CANARY_SIREN_LOG: join(dir, 'deep.log'),
        CLAUDE_PROJECT_DIR: project,
      },
    });
    expect(markerText()).toBe('');
    // The isolated python still did its job: the emit produced hook JSON,
    // and the enabled + version reads succeeded (no "NOT enabled" / unreadable).
    expect(r.status).toBe(0);
    const msg = (JSON.parse(r.stdout) as { systemMessage: string })
      .systemMessage;
    expect(msg).toContain('marketplace checkout missing');
    expect(msg).not.toContain('NOT enabled');
    expect(msg).not.toContain(
      "cannot read the installed canary plugin's version",
    );
  });

  it('canary-deep-siren.sh never imports json.py from the directory it runs in', () => {
    const home = join(dir, 'home');
    const mkt = join(dir, 'marketplace');
    mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
    mkdirSync(mkt, { recursive: true });
    execFileSync('git', ['init', '--quiet'], { cwd: mkt });
    writeFileSync(
      join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        plugins: {
          'canary@bop-clocktower': [{ gitCommitSha: 'b'.repeat(40) }],
        },
      }),
    );
    const config = join(dir, 'siren.json');
    writeFileSync(config, JSON.stringify({ doctorRepos: [join(dir, 'gone')] }));
    const log = join(dir, 'deep.log');
    const notifiers = stubNotifiers(dir);
    const r = runCapture('bash', [join(HOOKS, 'canary-deep-siren.sh')], {
      cwd: project,
      env: {
        ...process.env,
        PATH: `${notifiers.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
        HOME: home,
        CANARY_SIREN_LOG: log,
        CANARY_SIREN_FIX: join(dir, 'fix.sh'),
        CANARY_SIREN_CONFIG: config,
        CANARY_MARKETPLACE_DIR: mkt,
      },
    });
    expect(markerText()).toBe('');
    expect(r.status).toBe(0);
    // Both python reads ran cleanly: the manifest read (:89) produced no
    // "could not read", and the config read (:138) found the repo.
    const text = readFileSync(log, 'utf-8');
    expect(text).not.toContain('could not read');
    expect(text).toContain('configured doctorRepo gone does not exist');
    expect(notifiers.posted()).toContain('Canary deep siren');
  });
});
