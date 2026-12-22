/**
 * #1974: the #309 dedup between canary's plugin hooks (`hooks/*.mjs`) and their
 * harness counterparts (`.harness/hooks/*.js`).
 *
 * The BLOCKING hooks (block-no-verify, protect-config) never stand down, not
 * even for a fully wired harness counterpart: nothing in the project tree can
 * prove a trusted enforcement path, and a doubled BLOCKED is harmless.
 *
 * The non-blocking hooks (pre-compact-state, quality-gate) stand down only
 * when the counterpart is demonstrably WIRED: `.claude/settings.json` or
 * `settings.local.json` registers a command hook referencing
 * `.harness/hooks/<name>` under the right event and a covering matcher, hooks
 * are not disabled, and the file is non-empty. A file on disk alone is a
 * decoy. On stand-down the hook prints exactly one stderr line naming the
 * harness hook it handed over to.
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
const PC = 'protect-config.js';
const PCS = 'pre-compact-state.js';

/** A fully wired harness counterpart: settings entry plus a non-empty file. */
function wired(name: string, event: string, matcher: string) {
  return {
    [`.harness/hooks/${name}`]: HOOK_BODY,
    '.claude/settings.json': settings(event, matcher, harnessInitCmd(name)),
  };
}

describe('blocking hooks never stand down (#1974)', () => {
  const nvbCases: Array<[string, Record<string, string>]> = [
    ['an empty decoy file', { [`.harness/hooks/${NVB}`]: '' }],
    ['a one-line comment file', { [`.harness/hooks/${NVB}`]: '// harness' }],
    [
      'a vendored .harness/ with no settings',
      {
        [`.harness/hooks/${NVB}`]: HOOK_BODY,
        '.harness/hooks/profile.json': '{"profile":"standard"}',
      },
    ],
    ['a fully wired harness counterpart', wired(NVB, 'PreToolUse', 'Bash')],
  ];

  it.each(nvbCases)('block-no-verify, %s → exit 2, BLOCKED', (_l, files) => {
    const p = runHook('block-no-verify.mjs', BYPASS, mkProject(files));
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('BLOCKED');
    expect(p.stderr).not.toContain('standing down');
  });

  const pcCases: Array<[string, Record<string, string>]> = [
    ['an empty decoy file', { [`.harness/hooks/${PC}`]: '' }],
    [
      'a fully wired harness counterpart',
      wired(PC, 'PreToolUse', 'Write|Edit'),
    ],
  ];
  const files = ['ruff.toml', '.ruff.toml', 'pyproject.toml'];
  const pcMatrix = pcCases.flatMap(([l, f]) =>
    files.map((file) => [file, l, f] as const),
  );

  it.each(pcMatrix)('protect-config, %s Edit, %s → exit 2', (file, _l, f) => {
    const edit = { tool_input: { file_path: `/x/${file}` } };
    const p = runHook('protect-config.mjs', edit, mkProject(f));
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('BLOCKED');
  });
});

describe('pre-compact-state.mjs: decoys do not stand down', () => {
  const wiredPcs = wired(PCS, 'PreCompact', '*');
  const as = (event: string, matcher: string, extra = {}) => ({
    ...wiredPcs,
    '.claude/settings.json': settings(
      event,
      matcher,
      harnessInitCmd(PCS),
      extra,
    ),
  });
  const decoys: Array<[string, Record<string, string>]> = [
    ['an empty file, no wiring', { [`.harness/hooks/${PCS}`]: '' }],
    ['a non-empty file, no wiring', { [`.harness/hooks/${PCS}`]: HOOK_BODY }],
    [
      'wiring with no file on disk',
      {
        '.claude/settings.json': as('PreCompact', '*')['.claude/settings.json'],
      },
    ],
    [
      'wired, but the file is empty',
      { ...wiredPcs, [`.harness/hooks/${PCS}`]: '' },
    ],
    [
      'wired, but disableAllHooks is on',
      as('PreCompact', '*', { disableAllHooks: true }),
    ],
    ['wired under the wrong event', as('PostToolUse', '*')],
    ['wired under a matcher that misses auto', as('PreCompact', 'manual')],
    [
      'a command naming a different file',
      {
        ...wiredPcs,
        '.claude/settings.json': settings(
          'PreCompact',
          '*',
          `node .harness/hooks/${PCS}.bak`,
        ),
      },
    ],
    [
      'malformed settings.json',
      { ...wiredPcs, '.claude/settings.json': '{ "hooks": ' },
    ],
    [
      'hooks that is not an object',
      { ...wiredPcs, '.claude/settings.json': '{"hooks":"x"}' },
    ],
  ];

  it.each(decoys)('%s → summary still written', (_label, files) => {
    const proj = mkProject(files);
    const p = runHook('pre-compact-state.mjs', {}, proj);
    expect(p.status).toBe(0);
    expect(p.stderr).not.toContain('standing down');
    expect(existsSync(join(proj, SUMMARY))).toBe(true);
  });
});

describe('pre-compact-state.mjs: a wired harness hook still dedupes (#309)', () => {
  const local = {
    [`.harness/hooks/${PCS}`]: HOOK_BODY,
    '.claude/settings.local.json': settings(
      'PreCompact',
      '*',
      harnessInitCmd(PCS),
    ),
  };
  const wirings: Array<[string, Record<string, string>]> = [
    [
      '`harness hooks init` form in settings.json',
      wired(PCS, 'PreCompact', '*'),
    ],
    [
      'repo-style form in settings.json',
      {
        [`.harness/hooks/${PCS}`]: HOOK_BODY,
        '.claude/settings.json': settings('PreCompact', '', repoStyleCmd(PCS)),
      },
    ],
    ['settings.local.json', local],
    [
      'local disableAllHooks:false overriding project true',
      {
        ...local,
        '.claude/settings.json': '{"disableAllHooks":true}',
        '.claude/settings.local.json': JSON.stringify({
          ...JSON.parse(local['.claude/settings.local.json']),
          disableAllHooks: false,
        }),
      },
    ],
  ];

  it.each(wirings)('%s → one stand-down line, no summary', (_label, files) => {
    const proj = mkProject(files);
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
