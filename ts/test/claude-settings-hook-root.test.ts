/**
 * The committed `.claude/settings.json` must locate its hook scripts from the
 * PROJECT root, never from whatever git repository the session's cwd sits in.
 *
 * `$(git rev-parse --show-toplevel)` resolves the innermost repo. With the cwd
 * inside a nested foreign repo (a vendored or cloned checkout under this one),
 * that repo's `.harness/hooks/*.js` ran instead of ours (CWE-427/829), and when
 * the file was missing there node exited 1, a non-blocking code, so the
 * blocking hooks (block-no-verify, protect-config) silently stopped enforcing.
 *
 * Claude Code sets `CLAUDE_PROJECT_DIR` to the project root for every hook
 * command, so that is the only anchor accepted here (`CLAUDE_PLUGIN_ROOT` is
 * allowed for plugin-shipped scripts).
 *
 * The behavioural half runs every registered command string with its cwd
 * inside a nested scratch repo and asserts the OUTER project's script ran.
 * Nothing here executes a real hook script: the scratch project carries
 * stand-ins that only print which tree they came from.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SETTINGS = join(REPO_ROOT, '.claude', 'settings.json');

interface HookEntry {
  matcher?: string;
  hooks?: Array<{ type?: string; command?: string }>;
}

/** Every `command` hook string in the committed settings, with its event. */
function hookCommands(): Array<{ event: string; command: string }> {
  const parsed = JSON.parse(readFileSync(SETTINGS, 'utf-8')) as {
    hooks?: Record<string, HookEntry[]>;
  };
  const out: Array<{ event: string; command: string }> = [];
  for (const [event, entries] of Object.entries(parsed.hooks ?? {})) {
    for (const entry of entries) {
      for (const h of entry.hooks ?? []) {
        if (h.type === 'command' && typeof h.command === 'string') {
          out.push({ event, command: h.command });
        }
      }
    }
  }
  return out;
}

/** The `.harness/hooks/<name>.js` script a command runs. */
function scriptName(command: string): string {
  const m = /\.harness\/hooks\/([\w.-]+\.js)/.exec(command);
  if (!m) throw new Error(`no .harness/hooks script in: ${command}`);
  return m[1]!;
}

const ANCHOR = /^node "\$\{?(CLAUDE_PROJECT_DIR|CLAUDE_PLUGIN_ROOT)\}?\//;

describe('.claude/settings.json hook commands anchor on the project root', () => {
  const commands = hookCommands();

  it('registers hook commands at all (a zero denominator is not a pass)', () => {
    expect(commands.length).toBeGreaterThanOrEqual(9);
  });

  it('never resolves the root with git rev-parse --show-toplevel', () => {
    const offenders = commands.filter((c) =>
      c.command.includes('rev-parse --show-toplevel'),
    );
    expect(offenders).toEqual([]);
  });

  it('anchors every command on a quoted $CLAUDE_PROJECT_DIR (or plugin root)', () => {
    const unanchored = commands.filter((c) => !ANCHOR.test(c.command));
    expect(unanchored).toEqual([]);
  });
});

describe('hook commands run the outer project script from a nested repo', () => {
  const tmps: string[] = [];
  afterEach(() => {
    while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true });
  });

  /** A git repo at `dir` whose `.harness/hooks/<name>` prints `tag`. */
  function repoWithHooks(dir: string, names: string[], tag: string): void {
    mkdirSync(join(dir, '.harness', 'hooks'), { recursive: true });
    for (const n of names) {
      writeFileSync(
        join(dir, '.harness', 'hooks', n),
        `process.stdout.write(${JSON.stringify(tag)});\n`,
      );
    }
    execFileSync('git', ['init', '-q', dir]);
  }

  it.each(hookCommands())('$event: $command', ({ command }) => {
    const outer = mkdtempSync(join(tmpdir(), 'hook-root-'));
    tmps.push(outer);
    const nested = join(outer, 'vendor', 'foreign');
    const name = scriptName(command);
    repoWithHooks(outer, [name], 'outer');
    repoWithHooks(nested, [name], 'nested');

    const r = spawnSync('/bin/sh', ['-c', command], {
      cwd: nested,
      env: { ...process.env, CLAUDE_PROJECT_DIR: outer },
      input: '{}',
      encoding: 'utf-8',
    });

    expect(r.stdout).toBe('outer');
    expect(r.status).toBe(0);
  });
});
