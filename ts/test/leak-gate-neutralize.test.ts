/**
 * Head-controlled text in the leak gate's removed-symbol hits (#1957,
 * CWE-150).
 *
 * `leak-gate.yml` runs `scripts/check_removed_symbols.mjs` under
 * `pull_request_target`, and a removed-symbol hit prints the fork's file path.
 * Locally it also prints the matched doc line; on a public Actions log only
 * path:line since #2090, but the path still reaches the log. The old
 * `inert` guard handled CR, LF and `::` only, so ESC/OSC 8, C1, bidi and
 * zero-width characters in either reached the log raw.
 *
 * Now the matched line goes through ADR 0051's `plain`, and the path through
 * `visible`, so a newline or escape in a file name is shown as its code point
 * rather than dropped: the maintainer still needs the real name to find it.
 *
 * NOTE FOR EDITORS: this file is scanned by the gate. Offenders are synthetic.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'check_removed_symbols.mjs');

const ESC = '\u001b';
const BEL = '\u0007';
// OSC 8 hyperlink, screen clear, C1 CSI, RTL override, zero-width space.
const PAYLOAD =
  `${ESC}]8;;https://e.test${BEL}click${ESC}]8;;${BEL} ${ESC}[2J ` +
  '\u009b31m \u202erev \u200bzw';
// A removed surface, split so this file never matches it itself.
const REMOVED = ['canary', 'generate'].join(' ');

/** Every control (but LF) and format character, the classes #1957 names. */
const HOSTILE = /[\p{Cf}\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A fixture repo with one commit of `files`; returns [root, sha]. */
function committed(files: Record<string, string>): [string, string] {
  const root = mkdtempSync(join(tmpdir(), 'leak-neutralize-'));
  roots.push(root);
  const git = (...a: string[]) =>
    execFileSync('git', ['-C', root, ...a], { encoding: 'utf-8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body, 'utf-8');
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  return [root, git('rev-parse', 'HEAD')];
}

/** The gate in tree mode, as `pull_request_target` runs it on a fork. */
function scan(files: Record<string, string>) {
  const [root, sha] = committed(files);
  const env: Record<string, string | undefined> = {
    ...process.env,
    // Blanked: details are withheld on any Actions run, and CI runs this
    // suite as one. GITHUB_EVENT_NAME is cleared below for the same reason.
    GITHUB_ACTIONS: undefined,
    CANARY_LEAK_SCAN_ROOT: root,
    CANARY_LEAK_SCAN_TREE: sha,
    CANARY_PROPRIETARY_DENYLIST: 'Quuxlander',
    GITHUB_EVENT_NAME: undefined,
    GITHUB_BASE_REF: undefined,
    GITHUB_EVENT_BEFORE: undefined,
    CANARY_AUTHOR_RANGE: undefined,
  };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const res = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf-8', env });
  return { status: res.status ?? -1, out: `${res.stdout}${res.stderr}` };
}

describe('removed-symbol hits carry no hostile character', () => {
  it('in the matched doc line', () => {
    const { status, out } = scan({
      'README.md': `run ${REMOVED} ${PAYLOAD}\n`,
    });

    expect(status).toBe(1);
    expect(out).toContain(`README.md:1: run ${REMOVED}`);
    expect(out).not.toMatch(HOSTILE);
    expect(out).toContain('click');
    expect(out).toContain('rev zw');
  });

  // NTFS forbids these characters in a file name.
  it.skipIf(process.platform === 'win32')(
    'in the fork file path, shown as code points',
    () => {
      const { status, out } = scan({
        [`docs/guides/a${ESC}[2J\u202eb\u200bc\nd.md`]: `run ${REMOVED}\n`,
      });

      expect(status).toBe(1);
      expect(out).not.toMatch(HOSTILE);
      // Shown, not dropped: the maintainer needs the real name to find it.
      expect(out).toContain(
        'docs/guides/a\\x1b[2J\\u{202e}b\\u{200b}c\\x0ad.md',
      );
    },
  );

  it('and a `::` in the line still cannot form a workflow command', () => {
    const { status, out } = scan({
      'README.md': `${ESC}[0m::error::${REMOVED}\n`,
    });

    expect(status).toBe(1);
    expect(out).not.toMatch(HOSTILE);
    expect(out).not.toContain('::error::');
    expect(
      out.split(/\r?\n|\r/).some((l) => l.trimStart().startsWith('::')),
    ).toBe(false);
  });
});

/** True when some log line would be read as a runner command. */
const startsCommand = (out: string) =>
  out.split(/\r?\n|\r/).some((l) => /^(?:::|##\[)/.test(l.trimStart()));

describe('runner command prefixes are defanged after the character policy', () => {
  it('an odd run of colons leaves no `::` in the matched line', () => {
    const { status, out } = scan({
      'README.md': `:::error::${REMOVED} odd\n`,
    });

    expect(status).toBe(1);
    const hit = out.split('\n').find((l) => l.includes(' odd')) ?? '';
    expect(hit).toContain(REMOVED);
    expect(hit).not.toContain('::');
    expect(startsCommand(out)).toBe(false);
  });

  it('the legacy `##[command]` prefix in a matched line', () => {
    const { status, out } = scan({
      'README.md': `##[error]${REMOVED} legacy\n`,
    });

    expect(status).toBe(1);
    const hit = out.split('\n').find((l) => l.includes(' legacy')) ?? '';
    expect(hit).toContain(REMOVED);
    expect(hit).not.toContain('##[');
    expect(startsCommand(out)).toBe(false);
  });

  // NTFS forbids "\n" in a file name, so the fixture cannot exist on Windows.
  it.skipIf(process.platform === 'win32')(
    'the legacy `##[command]` prefix in a fork file path',
    () => {
      const { status, out } = scan({
        'docs/guides/x\n##[error]forged.md': `run ${REMOVED}\n`,
        'docs/guides/##[error]y.md': `run ${REMOVED}\n`,
      });

      expect(status).toBe(1);
      expect(out).toContain('forged.md');
      expect(out).not.toContain('##[');
      expect(startsCommand(out)).toBe(false);
    },
  );
});
