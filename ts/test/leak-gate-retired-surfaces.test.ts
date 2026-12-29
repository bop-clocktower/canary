/**
 * Retired install and ledger surfaces stay retired (#1441, #1554).
 *
 * The v6 cutover retired the Python engine, and with it the
 * `pipx install git+…` install path and `scripts/security_ledger.py` (ported
 * to `scripts/security_ledger.mjs` in #448). Live docs kept telling readers to
 * run both for months. The removed-symbol half of the leak gate now names
 * them, so they cannot come back on a live surface — while historical
 * surfaces (plans, change records, the changelog, the roadmap archive) keep
 * the text they had at the time.
 *
 * NOTE FOR EDITORS: this file is not on a scanned live surface (`ts/test/` is
 * outside the removed-symbol scope), so the retired strings below are inert.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'check_removed_symbols.mjs');

const PIPX_LINE =
  'pipx install git+https://github.com/bop-clocktower/canary@latest\n';
const LEDGER_LINE = 'python3 scripts/security_ledger.py\n';

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Scan a one-file fixture tree; returns the exit status and stdout. */
function scan(rel: string, body: string): { status: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'leak-retired-'));
  roots.push(root);
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), body, 'utf-8');
  execFileSync('git', ['-C', root, 'init', '-q']);
  execFileSync('git', ['-C', root, 'add', '-A']);
  const env: Record<string, string | undefined> = {
    ...process.env,
    // Blanked: details are withheld on any Actions run, and CI runs this
    // suite as one. GITHUB_EVENT_NAME is cleared below for the same reason.
    GITHUB_ACTIONS: undefined,
    CANARY_LEAK_SCAN_ROOT: root,
    // A synthetic term keeps the proprietary half out of its DEGRADED branch.
    CANARY_PROPRIETARY_DENYLIST: 'Quuxlander',
    CANARY_DENYLIST_FILE: join(root, 'no-such-denylist'),
    CANARY_LEAK_SCAN_TREE: undefined,
    GITHUB_EVENT_NAME: undefined,
    GITHUB_BASE_REF: undefined,
    GITHUB_EVENT_BEFORE: undefined,
    CANARY_AUTHOR_RANGE: undefined,
  };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf-8', env });
  return { status: r.status!, out: r.stdout };
}

describe('retired install and ledger commands on live surfaces', () => {
  it.each([
    ['docs/guides/overlays.md', PIPX_LINE],
    ['README.md', PIPX_LINE],
    ['action.yml', `echo "Install: ${PIPX_LINE.trim()}"\n`],
    ['agents/skills/claude-code/some-skill/SKILL.md', LEDGER_LINE],
    ['docs/wiki/Security.md', 'Run `scripts/security_ledger.py`.\n'],
  ])('flags %s', (rel, body) => {
    const { status, out } = scan(rel, body);
    expect(status).toBe(1);
    expect(out).toContain(rel);
  });

  it.each([
    ['docs/guides/overlays.md', 'npm i -g canary-test-cli\n'],
    ['action.yml', 'echo "Install: npx -p canary-test-cli canary"\n'],
    [
      'agents/skills/claude-code/some-skill/SKILL.md',
      'node scripts/security_ledger.mjs\n',
    ],
  ])('passes the current surface in %s', (rel, body) => {
    expect(scan(rel, body).status).toBe(0);
  });
});

// #1803: `--recommend-only` left with `generate` in v3 (ADR 0004); the
// keyless replacement is `canary recommend`.
const RECOMMEND_ONLY_LINE = 'Dry-run with `--recommend-only` first.\n';

describe('the removed --recommend-only flag on live surfaces', () => {
  it.each([
    ['AGENTS.md', RECOMMEND_ONLY_LINE],
    ['docs/wiki/Harness-Engineering-Integration.md', RECOMMEND_ONLY_LINE],
  ])('flags %s', (rel, body) => {
    const { status, out } = scan(rel, body);
    expect(status).toBe(1);
    expect(out).toContain(rel);
    expect(out).toContain('canary recommend');
  });

  it('passes the current command', () => {
    const body = 'Run `canary recommend "smoke test"` first.\n';
    expect(scan('AGENTS.md', body).status).toBe(0);
  });

  it.each([
    ['docs/knowledge/decisions/0004-remove-keyed-paths-at-v3.md'],
    ['docs/specs/cli-deprecation.md'],
    ['CHANGELOG.md'],
  ])('does not flag the historical record in %s', (rel) => {
    expect(scan(rel, RECOMMEND_ONLY_LINE).status).toBe(0);
  });
});

describe('historical surfaces keep the text they had at the time', () => {
  it.each([
    ['docs/plans/2026-06-21-plan.md', PIPX_LINE],
    ['docs/changes/some-change/plans/plan.md', LEDGER_LINE],
    ['docs/roadmap-archive.md', LEDGER_LINE],
    ['CHANGELOG.md', PIPX_LINE],
  ])('does not flag %s', (rel, body) => {
    expect(scan(rel, body).status).toBe(0);
  });
});
