/**
 * Behavioral tests for the plugin hooks under `hooks/*.mjs` (wired via
 * `.claude-plugin/hooks.json`). Replaces the retired `tests/unit/test_hooks.py`
 * after the Python→Node port (PR-B part 2). Drives each hook as a subprocess and
 * asserts the stdin-JSON → exit-code protocol:
 *   * block-no-verify — exit 2 on `git commit --no-verify`/`-n`, else 0;
 *   * protect-config — exit 2 on a protected Python config, else 0; fail-open 0;
 *   * quality-gate — never blocks (exit 0); runs ruff on .py edits (ruff-gated),
 *     and says on stderr when ruff is missing or cannot spawn (#1946);
 *   * pre-compact-state — writes the summary file, exit 0;
 *   * dedup — a `.harness/hooks/*.js` file on disk alone does NOT make a hook
 *     defer (#1974). Deferral needs the counterpart wired in project settings;
 *     the full wired/decoy matrix lives in plugin-hooks-dedup.test.ts.
 *
 * Hooks run with a temp project as cwd so the harness-JS dedup does not
 * short-circuit the real logic (there is no `.harness/hooks/` there unless a
 * test plants one).
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { reportAbstention } from './abstention-testkit.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = join(REPO, 'hooks');

function have(cmd: string): boolean {
  const r = spawnSync(cmd, ['--version'], { encoding: 'utf-8' });
  return !r.error && r.status === 0;
}
const HAVE_RUFF = have('ruff');
const itRuff = HAVE_RUFF ? it : it.skip;

// See the matching note in js-hooks-behavior.test.ts: no CI job installs ruff,
// so this skip has been invisible on every run (#650, #1057).
if (!HAVE_RUFF) {
  reportAbstention(
    'plugin-hooks ruff',
    'ruff is not installed — quality-gate.mjs was not exercised against a ' +
      'real .py edit on this run.',
  );
}

function runHook(hook: string, payload: unknown, cwd: string) {
  const r = spawnSync('node', [join(HOOKS, hook)], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    cwd,
    encoding: 'utf-8',
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const tmps: string[] = [];
function mkProject(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-hooks-'));
  tmps.push(dir);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return dir;
}
afterEach(() => {
  while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true });
});

describe('block-no-verify.mjs', () => {
  it('allows an ordinary git command', () => {
    const p = runHook(
      'block-no-verify.mjs',
      { tool_input: { command: 'git status' } },
      mkProject(),
    );
    expect(p.status).toBe(0);
  });

  it('blocks git commit --no-verify', () => {
    const p = runHook(
      'block-no-verify.mjs',
      { tool_input: { command: 'git commit --no-verify -m x' } },
      mkProject(),
    );
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('--no-verify flag detected');
  });

  it('blocks the -n short flag', () => {
    const p = runHook(
      'block-no-verify.mjs',
      { tool_input: { command: 'git commit -n -m x' } },
      mkProject(),
    );
    expect(p.status).toBe(2);
  });

  // Strict by design (audit F6): quoting is removed before the check, so a
  // quoted mention blocks too. The accepted cost of failing closed.
  it('blocks --no-verify even inside a quoted string', () => {
    const p = runHook(
      'block-no-verify.mjs',
      { tool_input: { command: "echo 'git commit --no-verify'" } },
      mkProject(),
    );
    expect(p.status).toBe(2);
  });

  it('still blocks when the harness counterpart is on disk but unwired (#1974)', () => {
    const proj = mkProject({
      '.harness/hooks/block-no-verify.js': '// harness hook',
    });
    const p = runHook(
      'block-no-verify.mjs',
      { tool_input: { command: 'git commit --no-verify -m x' } },
      proj,
    );
    // No settings wiring, so nothing else blocks the bypass: canary must.
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('--no-verify flag detected');
  });
});

describe('protect-config.mjs', () => {
  it('allows a non-config file', () => {
    const p = runHook(
      'protect-config.mjs',
      { tool_input: { file_path: 'foo.txt' } },
      mkProject(),
    );
    expect(p.status).toBe(0);
  });

  it('blocks a protected Python config', () => {
    const p = runHook(
      'protect-config.mjs',
      { tool_input: { file_path: '/x/pyproject.toml' } },
      mkProject(),
    );
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('protected config file');
  });

  it('fails open on empty stdin', () => {
    const p = runHook('protect-config.mjs', '', mkProject());
    expect(p.status).toBe(0);
    expect(p.stderr).toContain('fail-open');
  });
});

describe('quality-gate.mjs', () => {
  it('exits 0 (silently) for a non-Python file', () => {
    const p = runHook(
      'quality-gate.mjs',
      { tool_input: { file_path: 'foo.txt' } },
      mkProject(),
    );
    expect(p.status).toBe(0);
    expect(p.stderr).toBe('');
  });

  itRuff('runs ruff on a clean .py edit and never blocks', () => {
    const proj = mkProject({ 'clean.py': 'x = 1\n' });
    const p = runHook(
      'quality-gate.mjs',
      { tool_input: { file_path: join(proj, 'clean.py') } },
      proj,
    );
    expect(p.status).toBe(0);
    expect(p.stderr).toContain('ruff check passed');
  });
});

// #1946: a ruff that is missing or will not spawn used to exit 0 with no
// output, so "never ran" looked like "nothing to say". PATH is pinned to a
// temp bin/ so these run the same whether or not the host has ruff.
describe('quality-gate.mjs ruff availability (#1946)', () => {
  /** Run the hook on a clean .py edit with PATH = only `<proj>/bin`. */
  function runWithBin(ruff?: { body: string; mode: number }) {
    const proj = mkProject({ 'clean.py': 'x = 1\n' });
    const bin = join(proj, 'bin');
    mkdirSync(bin);
    if (ruff) {
      writeFileSync(join(bin, 'ruff'), ruff.body);
      chmodSync(join(bin, 'ruff'), ruff.mode);
    }
    const r = spawnSync(process.execPath, [join(HOOKS, 'quality-gate.mjs')], {
      input: JSON.stringify({
        tool_input: { file_path: join(proj, 'clean.py') },
      }),
      cwd: proj,
      encoding: 'utf-8',
      env: { ...process.env, PATH: bin },
    });
    return { status: r.status, stderr: r.stderr ?? '' };
  }

  it('says ruff was not found and still exits 0', () => {
    const p = runWithBin();
    expect(p.status).toBe(0);
    expect(p.stderr).toBe(
      '[quality-gate] ruff not found: Python lint skipped\n',
    );
  });

  it('names the error code when ruff exists but cannot spawn', () => {
    // On PATH but not executable: spawn fails with EACCES, not ENOENT.
    const p = runWithBin({ body: '#!/bin/sh\nexit 0\n', mode: 0o644 });
    expect(p.status).toBe(0);
    expect(p.stderr).toBe(
      '[quality-gate] ruff could not run (EACCES): Python lint skipped\n',
    );
  });

  it('control: a ruff that exits 0 still reports a pass', () => {
    const p = runWithBin({ body: '#!/bin/sh\nexit 0\n', mode: 0o755 });
    expect(p.status).toBe(0);
    expect(p.stderr).toBe('[quality-gate] ruff check passed\n');
  });

  it('control: a ruff that exits 1 still reports the issues', () => {
    const body = '#!/bin/sh\necho "clean.py:1:1: F401 unused"\nexit 1\n';
    const p = runWithBin({ body, mode: 0o755 });
    expect(p.status).toBe(0);
    expect(p.stderr).toContain('[quality-gate] ruff found issues:');
    expect(p.stderr).toContain('F401 unused');
  });
});

describe('pre-compact-state.mjs', () => {
  it('writes the summary file and exits 0', () => {
    const proj = mkProject();
    const p = runHook('pre-compact-state.mjs', {}, proj);
    expect(p.status).toBe(0);
    expect(
      existsSync(join(proj, '.harness', 'state', 'pre-compact-summary.json')),
    ).toBe(true);
  });

  it('still writes when the harness counterpart is on disk but unwired (#1974)', () => {
    const proj = mkProject({
      '.harness/hooks/pre-compact-state.js': '// harness hook',
    });
    const p = runHook('pre-compact-state.mjs', {}, proj);
    expect(p.status).toBe(0);
    expect(
      existsSync(join(proj, '.harness', 'state', 'pre-compact-summary.json')),
    ).toBe(true);
  });

  // CWE-59 (security-fleet audit pass 2, F1): the plugin runs this hook in
  // every project, and the project's tree decides what `.harness/state` is. A
  // committed symlink there pointed the summary write at any file the user can
  // write. The hook must refuse, stay fail-open (exit 0), and say why.
  describe.skipIf(process.platform === 'win32')('planted symlinks', () => {
    const SUMMARY = join('.harness', 'state', 'pre-compact-summary.json');

    it('a dangling summary link creates nothing outside the project', () => {
      const proj = mkProject();
      const outside = mkProject();
      const target = join(outside, 'pwned.json');
      mkdirSync(join(proj, '.harness', 'state'), { recursive: true });
      symlinkSync(target, join(proj, SUMMARY));

      const p = runHook('pre-compact-state.mjs', {}, proj);

      expect(p.status).toBe(0);
      expect(p.stderr).toMatch(/symlink/);
      expect(existsSync(target)).toBe(false);
    });

    it('a summary linked to an existing file leaves that file alone', () => {
      const proj = mkProject();
      const outside = mkProject({ 'keep.json': '{"keep":true}\n' });
      mkdirSync(join(proj, '.harness', 'state'), { recursive: true });
      symlinkSync(join(outside, 'keep.json'), join(proj, SUMMARY));

      const p = runHook('pre-compact-state.mjs', {}, proj);

      expect(p.status).toBe(0);
      expect(p.stderr).toMatch(/symlink/);
      expect(readFileSync(join(outside, 'keep.json'), 'utf-8')).toBe(
        '{"keep":true}\n',
      );
    });

    it('a symlinked .harness/state writes nothing into its target', () => {
      const proj = mkProject();
      const outside = mkProject();
      mkdirSync(join(proj, '.harness'));
      symlinkSync(outside, join(proj, '.harness', 'state'));

      const p = runHook('pre-compact-state.mjs', {}, proj);

      expect(p.status).toBe(0);
      expect(p.stderr).toMatch(/symlink/);
      expect(readdirSync(outside)).toEqual([]);
    });

    it('a symlinked .harness creates nothing under its target', () => {
      const proj = mkProject();
      const outside = mkProject();
      symlinkSync(outside, join(proj, '.harness'));

      const p = runHook('pre-compact-state.mjs', {}, proj);

      expect(p.status).toBe(0);
      expect(p.stderr).toMatch(/symlink/);
      expect(readdirSync(outside)).toEqual([]);
    });
  });
});
