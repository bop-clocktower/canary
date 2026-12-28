/**
 * Contract tests for `scripts/roadmap-sync.mjs` (#595).
 *
 * The wrapper guards two different hazards, and only one of them has an upstream
 * flag:
 *
 * 1. Open/closed write-back — `--no-state-change` covers it, and the wrapper
 *    appends it unconditionally.
 * 2. Body replacement — nothing covers it. `updateTicket` sets
 *    `patch.body` from the row's `Summary`, so patching a linked issue
 *    overwrites whatever a human wrote there. Every row is linked, so one
 *    `--apply` flattens one issue body per row. There is no `--no-patch`.
 *
 * The refusal states that count, and states it from the file rather than from
 * a literal — it read "38" for a while after #628 made it 45, which is a
 * safety message quietly understating its own blast radius.
 *
 * So `--apply` requires `--i-know-this-rewrites-bodies`. Not a block — the
 * command is legitimate once someone has decided the roadmap should win — but it
 * cannot be reached by muscle memory.
 *
 * Tests drive a stub through `HARNESS_BIN` rather than invoking the real CLI, so
 * they assert the argv contract offline and never touch the network or the
 * tracker.
 */

import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'roadmap-sync.mjs');
const OVERRIDE = '--i-know-this-rewrites-bodies';

interface Run {
  status: number;
  output: string;
  /** argv the stub saw, or null if it was never reached. */
  argv: string[] | null;
}

describe('roadmap-sync wrapper', () => {
  let dir: string;
  let stub: string;
  let argvLog: string;

  /** A fake `harness` that records its argv and exits with `exitCode`. */
  function writeStub(exitCode = 0): void {
    writeFileSync(
      stub,
      `#!${process.execPath}
require('node:fs').writeFileSync(
  ${JSON.stringify(argvLog)},
  JSON.stringify(process.argv.slice(2)),
);
process.exit(${exitCode});
`,
    );
    chmodSync(stub, 0o755);
  }

  /** argv the stub recorded, or null when it was never reached. */
  const recordedArgv = (): string[] | null => {
    try {
      return JSON.parse(readFileSync(argvLog, 'utf-8')) as string[];
    } catch {
      return null;
    }
  };

  /**
   * PATH is the stub's own folder and nothing is inherited, so a wrapper that
   * ignored HARNESS_BIN could not reach a real `harness`, `npx` or token: some
   * of these tests pass `--apply`.
   */
  const stubEnv = (): NodeJS.ProcessEnv => ({ PATH: dir, HARNESS_BIN: stub });

  const run = (...args: string[]): Run => {
    const { status, output } = runCapture(process.execPath, [SCRIPT, ...args], {
      env: stubEnv(),
      failureStatus: 2,
    });
    return { status, output, argv: recordedArgv() };
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'syncwrap-'));
    stub = join(dir, 'harness-stub.js');
    argvLog = join(dir, 'argv.json');
    writeStub();
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses --apply without the override, before spawning anything', () => {
    const result = run('--apply');

    expect(result.status).toBe(2);
    expect(result.argv, 'harness must not run at all').toBeNull();
  });

  it('names the override flag and the reason in the refusal', () => {
    const { output } = run('--apply');

    expect(output).toContain(OVERRIDE);
    expect(output).toMatch(/body|bodies/i);
  });

  it('states the CURRENT number of issue bodies at risk', () => {
    // The refusal used to hard-code "38 rows". #628 added 7, and the message
    // kept saying 38 — a safety warning understating its own blast radius by
    // seven people's writing. A number that has already drifted once will
    // drift again, so it is derived from the file rather than restated.
    const linked = readFileSync(
      join(REPO_ROOT, 'docs', 'roadmap.md'),
      'utf8',
    ).match(/^- \*\*External-ID:\*\* (?!—\s*$)\S/gm);

    expect(
      linked,
      'no linked rows found — the count would be vacuous',
    ).not.toBeNull();

    const { output } = run('--apply');

    // Assert the PHRASE, not the bare number. The refusal cites issue ranges
    // (#486, #591-#594, #601-#619), so `toContain('45')` also passes on "94"
    // inside a citation — and on any single digit — without the count ever
    // being printed.
    expect(output).toContain(`${linked!.length} rows are linked`);
    expect(output).toContain(`${linked!.length} hand-written bodies`);
  });

  it('says so rather than printing a confident zero when the roadmap is unreadable', () => {
    // The degraded branch of blastRadius(). A safety message that reports
    // "0 rows are linked" when it simply could not read the file is the same
    // false-green shape this roadmap work exists to remove.
    //
    // The script resolves the roadmap relative to its OWN location, so a copy
    // in a temp directory has no sibling docs/roadmap.md — the unreadable
    // condition, reached without touching the real file.
    const orphan = join(dir, 'roadmap-sync.mjs');
    // Its one import still points at the real file.
    const lib = new URL('./lib/workflow-command.mjs', pathToFileURL(SCRIPT));
    const source = readFileSync(SCRIPT, 'utf-8');
    writeFileSync(
      orphan,
      source.replace('./lib/workflow-command.mjs', lib.href),
    );

    const { status, output } = runCapture(
      process.execPath,
      [orphan, '--apply'],
      { env: stubEnv(), failureStatus: 2 },
    );

    expect(status).toBe(2);
    expect(output).toContain('An unknown number of rows are linked');
    expect(output).toContain('an unknown number of hand-written bodies');
    expect(output).not.toMatch(/\b0 rows\b/);
  });

  it('proceeds when the override is given', () => {
    const result = run('--apply', OVERRIDE);

    expect(result.status).toBe(0);
    expect(result.argv).toContain('--apply');
  });

  it('does not forward the override to harness, which would reject it', () => {
    expect(run('--apply', OVERRIDE).argv).not.toContain(OVERRIDE);
  });

  it('needs no override for a dry run — the default path stays frictionless', () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(result.argv).not.toContain('--apply');
  });

  it('always appends --no-state-change', () => {
    expect(run().argv).toContain('--no-state-change');
    expect(run('--apply', OVERRIDE).argv).toContain('--no-state-change');
  });

  it('invokes the roadmap sync subcommand', () => {
    expect(run().argv?.slice(0, 3)).toEqual([
      'roadmap',
      'sync',
      '--no-state-change',
    ]);
  });

  it('passes other flags through untouched', () => {
    expect(run('--json', '--no-create').argv).toEqual(
      expect.arrayContaining(['--json', '--no-create']),
    );
  });

  it('forwards a non-zero exit code rather than flattening it', () => {
    // 3 is ZERO DENOMINATOR upstream — an abstention that must not read as 0.
    writeStub(3);
    expect(run().status).toBe(3);
  });

  it('names a CLI it cannot run without opening a CI command (#2129)', () => {
    const bin = join(dir, 'no\n::error::PWN ##[error]PWN ##vso[a.b]PWN');
    const { status, output } = runCapture(process.execPath, [SCRIPT], {
      env: { PATH: dir, HARNESS_BIN: bin },
      failureStatus: 2,
    });
    expect(status).toBe(2);
    expect(output).toContain('PWN');
    expect(output).not.toMatch(/^\s*::|##\[|##vso/m);
  });
});
