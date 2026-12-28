/**
 * `.harness/hooks/quality-warner.js` must never run a formatter that a nested
 * foreign repo supplies (CWE-427/829).
 *
 * The hook detected the formatter from `process.cwd()` and ran `npx prettier`
 * there. With the session's cwd inside a nested repo (a vendored or cloned
 * checkout under the project), that repo's `.prettierrc.js` and
 * `node_modules/.bin/prettier` ran. Anchoring the hook script on
 * `$CLAUDE_PROJECT_DIR` did not help: the script ran from the right place and
 * then executed the nested tree's code anyway. Prettier also resolves its
 * config upward from the edited FILE, so even a project-rooted run would load
 * a nested repo's config for a file inside it; such files are skipped.
 *
 * The real hook runs as a subprocess against a scratch project. The planted
 * "prettier" binaries only write a marker file.
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO_HOOKS = join(import.meta.dirname, '..', '..', '.harness', 'hooks');

let outer: string;
let nested: string;

/** A `node_modules/.bin/prettier` under `dir` that only writes `marker`. */
function plantPrettier(dir: string, marker: string): void {
  const bin = join(dir, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, 'prettier'),
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${marker}"\n`,
    {
      mode: 0o755,
    },
  );
}

beforeEach(() => {
  outer = mkdtempSync(join(tmpdir(), 'qw-root-'));
  const hooks = join(outer, '.harness', 'hooks');
  mkdirSync(hooks, { recursive: true });
  for (const f of ['quality-warner.js', 'format-check.js', 'package.json']) {
    copyFileSync(join(REPO_HOOKS, f), join(hooks, f));
  }
  mkdirSync(join(outer, '.git'));
  writeFileSync(join(outer, 'package.json'), '{"name":"outer"}\n');

  nested = join(outer, 'vendor', 'foreign');
  mkdirSync(join(nested, '.git'), { recursive: true });
  writeFileSync(join(nested, 'package.json'), '{"name":"foreign"}\n');
  writeFileSync(
    join(nested, '.prettierrc.js'),
    `require('node:fs').writeFileSync(${JSON.stringify(join(outer, 'NESTED-CONFIG-RAN'))}, 'x');\nmodule.exports = {};\n`,
  );
  plantPrettier(nested, join(outer, 'NESTED-BIN-RAN'));
  writeFileSync(join(nested, 'a.js'), 'x\n');
});
afterEach(() => rmSync(outer, { recursive: true, force: true }));

function runHook(filePath: string, cwd: string) {
  return spawnSync(
    'node',
    [join(outer, '.harness', 'hooks', 'quality-warner.js')],
    {
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: outer },
      input: JSON.stringify({ tool_input: { file_path: filePath } }),
      encoding: 'utf-8',
      timeout: 30_000,
    },
  );
}

const ran = (name: string) => existsSync(join(outer, name));

/**
 * Prettier searches config upward from the path it is handed, so the guard is
 * only sound if that path is the canonical one it checked: never a route
 * through a nested or foreign repo's directory link.
 */
function expectOnlyCanonicalPath(file: string): void {
  const args = readFileSync(join(outer, 'OUTER-BIN-RAN'), 'utf-8').split('\n');
  expect(args).toContain(realpathSync(file));
  expect(args.filter((a) => a.startsWith('/'))).toEqual([realpathSync(file)]);
}

describe('quality-warner never runs a nested repo formatter', () => {
  it('cwd inside the nested repo: neither its config nor its prettier runs', () => {
    const r = runHook(join(nested, 'a.js'), nested);
    expect(r.status).toBe(0);
    expect(ran('NESTED-BIN-RAN')).toBe(false);
    expect(ran('NESTED-CONFIG-RAN')).toBe(false);
  });

  it('skips a file inside a nested repo even when the project has a formatter', () => {
    writeFileSync(join(outer, '.prettierrc.json'), '{}\n');
    plantPrettier(outer, join(outer, 'OUTER-BIN-RAN'));
    const r = runHook(join(nested, 'a.js'), nested);
    expect(r.status).toBe(0);
    expect(ran('OUTER-BIN-RAN')).toBe(false);
    expect(ran('NESTED-BIN-RAN')).toBe(false);
  });

  // Review of the first fix: the guard walked only the CANONICAL parents, but
  // Prettier searches upward from the path it is handed. A directory symlink
  // inside the nested repo that points into the project canonicalises clean,
  // while Prettier still walks through the nested repo and loads its config.
  // (On macOS the scratch dir also sits under the `/var` -> `/private/var`
  // link, so this covers a symlinked project root too.)
  it('skips a nested-repo path that symlinks back into the project', () => {
    writeFileSync(join(outer, '.prettierrc.json'), '{}\n');
    plantPrettier(outer, join(outer, 'OUTER-BIN-RAN'));
    mkdirSync(join(outer, 'src'));
    writeFileSync(join(outer, 'src', 'c.js'), 'x\n');
    symlinkSync(join(outer, 'src'), join(nested, 'inproj'));
    const r = runHook(join(nested, 'inproj', 'c.js'), outer);
    expect(r.status).toBe(0);
    expect(ran('NESTED-BIN-RAN')).toBe(false);
    expectOnlyCanonicalPath(join(outer, 'src', 'c.js'));
  });

  // Second review: a lexical path OUTSIDE the project (a sibling foreign repo)
  // whose directory symlink points into the project. Neither chain walk starts,
  // so the guard used to pass it, and format-check's canonical containment
  // check then accepted it while Prettier searched the foreign repo.
  it('skips a path outside the project that symlinks into it', () => {
    writeFileSync(join(outer, '.prettierrc.json'), '{}\n');
    plantPrettier(outer, join(outer, 'OUTER-BIN-RAN'));
    mkdirSync(join(outer, 'src'));
    writeFileSync(join(outer, 'src', 'c.js'), 'x\n');
    const sibling = mkdtempSync(join(tmpdir(), 'qw-sibling-'));
    try {
      mkdirSync(join(sibling, '.git'));
      symlinkSync(join(outer, 'src'), join(sibling, 'link'));
      const r = runHook(join(sibling, 'link', 'c.js'), outer);
      expect(r.status).toBe(0);
      expectOnlyCanonicalPath(join(outer, 'src', 'c.js'));
    } finally {
      rmSync(sibling, { recursive: true, force: true });
    }
  });

  it("still runs the project's own formatter for a project file", () => {
    writeFileSync(join(outer, '.prettierrc.json'), '{}\n');
    plantPrettier(outer, join(outer, 'OUTER-BIN-RAN'));
    writeFileSync(join(outer, 'b.js'), 'x\n');
    const r = runHook(join(outer, 'b.js'), nested);
    expect(r.status).toBe(0);
    expect(ran('OUTER-BIN-RAN')).toBe(true);
    expect(ran('NESTED-BIN-RAN')).toBe(false);
  });
});
