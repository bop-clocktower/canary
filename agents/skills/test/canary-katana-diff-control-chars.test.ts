// #1848 widened, #1910: katana's default diff mode (the mode the Deleted-test
// guard job runs on every PR) echoed three ledger- and repo-sourced messages
// to stderr raw (CWE-150), after the `--check` half was already fixed:
//
//   - the ledger write's error, where a ledger that is not valid JSON makes
//     the parse error quote the file's own bytes;
//   - the "using <file>" note, which names a critical-areas map found under
//     the repo path;
//   - the diff read error, which names the `--diff-file` path.
//
// An ESC/OSC 8 sequence in any of them could clear the screen, recolour a CI
// log or plant a hidden hyperlink. All three now pass through `visible()`.
//
// Every control character below is written as a `\u` escape, never as a raw
// byte (CWE-1007).

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/canary-katana/scripts/cli.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

// A screen-clearing CSI, an OSC 8 hyperlink (ESC-terminated), a C1 CSI and a
// right-to-left override.
const HOSTILE =
  '\u001b[2J\u001b]8;;http://example.invalid\u001b\\click\u001b]8;;\u001b\\\u009b31m\u202e';
// A file name cannot hold `/`, so the path fixtures drop the OSC 8 URL.
const NAME_HOSTILE = '\u001b[2J\u009b31m\u202e';

const REMOVAL = `diff --git a/tests/test_points.py b/tests/test_points.py
deleted file mode 100644
index 1111111..0000000
--- a/tests/test_points.py
+++ /dev/null
@@ -1,2 +0,0 @@
-def test_earns_points():
-    assert True
`;

function tmpDir(name = 'katana-diff-cc-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  tmps.push(dir);
  return dir;
}

/** Run diff mode with `args`, capturing stderr. */
function runDiff(args: string[]) {
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  const code = main(args);
  vi.restoreAllMocks();
  return { code, err: err.join('\n') };
}

const RAW = /[\p{C}\u2028\u2029]/u;

describe('katana diff mode echoes errors to stderr escaped (#1848, #1910)', () => {
  it('a ledger that is not valid JSON reaches stderr escaped', () => {
    const repo = tmpDir();
    const diffFile = path.join(repo, 'del.diff');
    fs.writeFileSync(diffFile, REMOVAL);
    const ledgerFile = path.join(repo, 'ledger.json');
    // Invalid JSON whose parse error quotes the planted bytes.
    fs.writeFileSync(ledgerFile, `{"entries": [${HOSTILE}`);
    const { code, err } = runDiff([
      '--repo',
      repo,
      '--diff-file',
      diffFile,
      '--ledger',
      ledgerFile,
    ]);
    expect(code).toBe(1);
    // The message is still there, with the ESC shown rather than sent.
    expect(err).toContain('\\x1b');
    expect(err).not.toMatch(RAW);
  });

  it('the "using <file>" note for a found critical-areas map is escaped', () => {
    const repo = path.join(tmpDir(), `repo${NAME_HOSTILE}`);
    fs.mkdirSync(path.join(repo, '.canary'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, '.canary', 'critical-areas.json'),
      JSON.stringify({ generated: '2026-12-01', areas: [] }),
    );
    const diffFile = path.join(repo, 'del.diff');
    fs.writeFileSync(diffFile, REMOVAL);
    const { err } = runDiff([
      '--repo',
      repo,
      '--diff-file',
      diffFile,
      '--no-write',
    ]);
    expect(err).toContain('using ');
    expect(err).toContain('repo\\x1b[2J\\x9b31m\\u{202e}');
    expect(err).not.toMatch(RAW);
  });

  it('a --diff-file that does not exist is named escaped', () => {
    const repo = tmpDir();
    const missing = path.join(repo, `gone${NAME_HOSTILE}.diff`);
    const { code, err } = runDiff(['--repo', repo, '--diff-file', missing]);
    expect(code).toBe(1);
    expect(err).toContain('diff file not found');
    expect(err).toContain('gone\\x1b[2J\\x9b31m\\u{202e}.diff');
    expect(err).not.toMatch(RAW);
  });

  // root reads a mode-000 file anyway, so the EACCES this needs never comes.
  it.skipIf(process.getuid?.() === 0)(
    'a --diff-file that cannot be read is named escaped',
    () => {
      const repo = tmpDir();
      // An unreadable file: the read throws EACCES, and the OS error names
      // the path with its ESC in it.
      const locked = path.join(repo, `locked${NAME_HOSTILE}.diff`);
      fs.writeFileSync(locked, REMOVAL);
      fs.chmodSync(locked, 0o000);
      const { code, err } = runDiff(['--repo', repo, '--diff-file', locked]);
      fs.chmodSync(locked, 0o600);
      expect(code).toBe(1);
      expect(err).toContain('could not read diff');
      expect(err).toContain('locked\\x1b[2J\\x9b31m\\u{202e}.diff');
      expect(err).not.toMatch(RAW);
    },
  );
});
