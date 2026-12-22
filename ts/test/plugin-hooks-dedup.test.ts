/**
 * #1974: the #309 dedup between canary's plugin hooks (`hooks/*.mjs`) and their
 * harness counterparts (`.harness/hooks/*.js`).
 *
 * A canary hook stands down only when its harness counterpart is demonstrably
 * WIRED: the project's `.claude/settings.json` or `.claude/settings.local.json`
 * registers a command hook that references `.harness/hooks/<name>`, under the
 * right event and a matcher covering the tool, hooks are not disabled, and the
 * file exists and is non-empty. A file on disk alone is a decoy, and canary's
 * guard keeps running. On stand-down the hook prints exactly one stderr line
 * naming the harness hook it handed over to.
 *
 * Each hook runs as a subprocess with a temp project as cwd. Nothing here
 * reads or writes a real settings file.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const HOOKS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'hooks',
);
const BYPASS = { tool_input: { command: 'git commit --no-verify -m x' } };
const SUMMARY = join('.harness', 'state', 'pre-compact-summary.json');
const HOOK_BODY = '#!/usr/bin/env node\nprocess.exit(0);\n';

/** The command `harness hooks init` (CLI 14.1.1, buildHookCommand) writes. */
function harnessInitCmd(name: string): string {
  return (
    'g="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"' +
    ` || exit 0; f="$(dirname "$g")/.harness/hooks/${name}"; [ -f "$f" ]` +
    ' || exit 0; exec node "$f"'
  );
}

/** The hand-written form canary's own `.claude/settings.json` uses. */
function repoStyleCmd(name: string): string {
  return `node "$(git rev-parse --show-toplevel)/.harness/hooks/${name}"`;
}

function settings(
  event: string,
  matcher: string,
  command: string,
  extra: Record<string, unknown> = {},
): string {
  const entry = { matcher, hooks: [{ type: 'command', command }] };
  return JSON.stringify({ ...extra, hooks: { [event]: [entry] } });
}

const tmps: string[] = [];
function mkProject(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-dedup-'));
  tmps.push(dir);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}
afterEach(() => {
  while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true });
});

function runHook(hook: string, payload: unknown, cwd: string, path?: string) {
  const env = path ? { ...process.env, PATH: path } : process.env;
  const r = spawnSync('node', [join(HOOKS, hook)], {
    input: JSON.stringify(payload),
    cwd,
    env,
    encoding: 'utf-8',
  });
  return { status: r.status, stderr: r.stderr ?? '' };
}

/** Exactly one stderr line, and it names the harness hook handed over to. */
function expectOneStandDownLine(stderr: string, name: string): void {
  const lines = stderr.split('\n').filter((l) => l.trim());
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain(`.harness/hooks/${name}`);
  expect(lines[0]).toContain('standing down');
}

const NVB = 'block-no-verify.js';
const wiredNvb = (cmd = harnessInitCmd(NVB), file = 'settings.json') => ({
  [`.harness/hooks/${NVB}`]: HOOK_BODY,
  [`.claude/${file}`]: settings('PreToolUse', 'Bash', cmd),
});
/** The file on disk, plus a settings.json registering it as given. */
const nvbAs = (event: string, matcher: string, extra = {}) => ({
  ...wiredNvb(),
  '.claude/settings.json': settings(event, matcher, harnessInitCmd(NVB), extra),
});

describe('block-no-verify.mjs: decoys still block', () => {
  const decoys: Array<[string, Record<string, string>]> = [
    ['an empty file, no wiring', { [`.harness/hooks/${NVB}`]: '' }],
    ['a one-line comment file', { [`.harness/hooks/${NVB}`]: '// harness' }],
    [
      'a vendored .harness/ with no settings',
      {
        [`.harness/hooks/${NVB}`]: HOOK_BODY,
        '.harness/hooks/profile.json': '{"profile":"standard"}',
        '.harness/hooks/package.json': '{"type":"module"}',
      },
    ],
    [
      'wiring with no file on disk',
      { '.claude/settings.json': settings('PreToolUse', 'Bash', 'x') },
    ],
    [
      'wired, but the file is empty',
      { ...wiredNvb(), [`.harness/hooks/${NVB}`]: '' },
    ],
    [
      'wired, but disableAllHooks is on',
      nvbAs('PreToolUse', 'Bash', { disableAllHooks: true }),
    ],
    ['wired under the wrong event', nvbAs('PostToolUse', 'Bash')],
    [
      'wired under a matcher that misses Bash',
      nvbAs('PreToolUse', 'Write|Edit'),
    ],
    [
      'a command naming a different file',
      wiredNvb(`node .harness/hooks/${NVB}.bak`),
    ],
    [
      'malformed settings.json',
      { ...wiredNvb(), '.claude/settings.json': '{ "hooks": ' },
    ],
    [
      'settings.json whose hooks is not an object',
      { ...wiredNvb(), '.claude/settings.json': '{"hooks":"PreToolUse"}' },
    ],
  ];

  it.each(decoys)('%s → exit 2, BLOCKED', (_label, files) => {
    const p = runHook('block-no-verify.mjs', BYPASS, mkProject(files));
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('BLOCKED');
    expect(p.stderr).not.toContain('standing down');
  });
});

describe('block-no-verify.mjs: a wired harness hook still dedupes (#309)', () => {
  const wirings: Array<[string, Record<string, string>]> = [
    ['`harness hooks init` form in settings.json', wiredNvb()],
    ['repo-style form in settings.json', wiredNvb(repoStyleCmd(NVB))],
    [
      'settings.local.json',
      wiredNvb(harnessInitCmd(NVB), 'settings.local.json'),
    ],
    [
      'disableAllHooks true in settings.json, false in settings.local.json',
      {
        ...nvbAs('PreToolUse', 'Bash', { disableAllHooks: true }),
        '.claude/settings.local.json': '{"disableAllHooks":false}',
      },
    ],
  ];

  it.each(wirings)('%s → exit 0, one stand-down line', (_label, files) => {
    const p = runHook('block-no-verify.mjs', BYPASS, mkProject(files));
    expect(p.status).toBe(0);
    expectOneStandDownLine(p.stderr, NVB);
  });
});

describe('protect-config.mjs', () => {
  const PC = 'protect-config.js';
  const ruffEdit = { tool_input: { file_path: '/x/ruff.toml' } };
  const wired = {
    [`.harness/hooks/${PC}`]: HOOK_BODY,
    '.claude/settings.json': settings(
      'PreToolUse',
      'Write|Edit',
      harnessInitCmd(PC),
    ),
  };

  it('an empty decoy file still blocks a ruff.toml Edit', () => {
    const proj = mkProject({ [`.harness/hooks/${PC}`]: '' });
    const p = runHook('protect-config.mjs', ruffEdit, proj);
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('BLOCKED');
  });

  it('a wired harness hook takes ruff.toml, with one stand-down line', () => {
    const p = runHook('protect-config.mjs', ruffEdit, mkProject(wired));
    expect(p.status).toBe(0);
    expectOneStandDownLine(p.stderr, PC);
  });

  it('a wired harness hook does not take pyproject.toml', () => {
    const edit = { tool_input: { file_path: '/x/pyproject.toml' } };
    const p = runHook('protect-config.mjs', edit, mkProject(wired));
    expect(p.status).toBe(2);
    expect(p.stderr).not.toContain('standing down');
  });
});

describe('pre-compact-state.mjs', () => {
  const PCS = 'pre-compact-state.js';

  it('an empty decoy file does not stop the summary being written', () => {
    const proj = mkProject({ [`.harness/hooks/${PCS}`]: '' });
    expect(runHook('pre-compact-state.mjs', {}, proj).status).toBe(0);
    expect(existsSync(join(proj, SUMMARY))).toBe(true);
  });

  it('a wired harness hook is the only writer, with one stand-down line', () => {
    const proj = mkProject({
      [`.harness/hooks/${PCS}`]: HOOK_BODY,
      '.claude/settings.json': settings('PreCompact', '*', harnessInitCmd(PCS)),
    });
    const p = runHook('pre-compact-state.mjs', {}, proj);
    expect(p.status).toBe(0);
    expectOneStandDownLine(p.stderr, PCS);
    expect(existsSync(join(proj, SUMMARY))).toBe(false);
  });
});

describe('quality-gate.mjs', () => {
  const QW = 'quality-warner.js';
  const wiring = settings('PostToolUse', 'Edit|Write', harnessInitCmd(QW));

  /** A stub `ruff` on PATH, so whether the hook ran ruff is observable. */
  function withStubRuff(files: Record<string, string>) {
    const proj = mkProject({ ...files, 'bin/ruff': '#!/bin/sh\nexit 0\n' });
    chmodSync(join(proj, 'bin', 'ruff'), 0o755);
    writeFileSync(join(proj, 'clean.py'), 'x = 1\n');
    const path = `${join(proj, 'bin')}:${process.env.PATH ?? ''}`;
    const edit = { tool_input: { file_path: join(proj, 'clean.py') } };
    return runHook('quality-gate.mjs', edit, proj, path);
  }

  it('an empty decoy file plus a ruff config still runs ruff', () => {
    const p = withStubRuff({ [`.harness/hooks/${QW}`]: '', 'ruff.toml': '' });
    expect(p.status).toBe(0);
    expect(p.stderr).toContain('ruff check passed');
    expect(p.stderr).not.toContain('standing down');
  });

  it('a wired harness hook without a ruff config still runs ruff', () => {
    const p = withStubRuff({
      [`.harness/hooks/${QW}`]: HOOK_BODY,
      '.claude/settings.json': wiring,
    });
    expect(p.stderr).toContain('ruff check passed');
  });

  it('a wired harness hook plus a ruff config stands down once', () => {
    const p = withStubRuff({
      [`.harness/hooks/${QW}`]: HOOK_BODY,
      '.claude/settings.json': wiring,
      '.ruff.toml': '',
    });
    expect(p.status).toBe(0);
    expectOneStandDownLine(p.stderr, QW);
  });
});
