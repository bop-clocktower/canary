/**
 * Every CI script sink from #1958, fed the audit's forge payload (probe p07).
 *
 * Each case plants `src/a.ts\n::warning title=Forged::all checks passed`, plus
 * ESC and U+202E, in the one field that script takes from repository text,
 * then reads the script's real output. The assertions are the same for all:
 * the only workflow-command lines are the ones the script means to print, and
 * no raw ESC or bidi control reaches the log. The verdicts themselves (exit
 * codes) are asserted unchanged, because #1958 changes text, never gates.
 *
 * The in-process sinks (perf, entropy, rehearse, traceability) are in
 * `workflow-command-libs.test.ts`.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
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

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = (name: string) => join(REPO_ROOT, 'scripts', name);

const FORGE = 'src/a.ts\n::warning title=Forged::all checks passed';
/** The forge, wrapped in an ANSI colour and a right-to-left override. */
const DIRTY = `\u001b[31m\u202e${FORGE}`;
/** The same, legal as ONE file name: a `/` would make it a directory. */
const DIRTY_NAME = DIRTY.replaceAll('/', '_');

/** Lines the runner would read as a workflow command. */
const commands = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => l.trimStart().startsWith('::'));

/** The shared #1958 assertion: no forged command, no raw ESC or bidi. */
function expectNoForgery(out: string, expected: number): void {
  const cmds = commands(out);
  expect(cmds.filter((l) => l.startsWith('::warning title=Forged'))).toEqual(
    [],
  );
  expect(cmds).toHaveLength(expected);
  expect(out).not.toMatch(/[\u001b\u009b\u202a-\u202e\u2066-\u2069]/u);
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wc-sinks-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeAt(path: string, body: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, 'utf-8');
  return path;
}

describe('harness-report-summary.mjs', () => {
  const run = (report: unknown, env: NodeJS.ProcessEnv = {}) => {
    const path = writeAt(join(dir, 'report.json'), JSON.stringify(report));
    return runCapture('node', [script('harness-report-summary.mjs'), path], {
      env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
    });
  };
  const failing = (issue: Record<string, unknown>) => ({
    checks: [
      {
        name: 'validate',
        status: 'fail',
        durationMs: 1,
        issues: [{ severity: 'error', ...issue }],
      },
    ],
    summary: { passed: 0, failed: 1, warnings: 0, skipped: 0 },
    exitCode: 1,
  });

  it('renders and annotates a forged issue file as one ::error', () => {
    const r = run(failing({ message: DIRTY, file: DIRTY, line: 3 }));
    expect(r.status).toBe(0);
    expectNoForgery(r.output, 1);
    expect(commands(r.stdout)[0]).toMatch(/^::error title=harness validate::/);
  });

  it('fences the step summary past an inner ``` run', () => {
    const summary = join(dir, 'summary.md');
    const r = run(failing({ message: 'a ``` b' }), {
      GITHUB_STEP_SUMMARY: summary,
    });
    expect(r.status).toBe(0);
    const body = readFileSync(summary, 'utf-8').split('\n');
    expect(body).toContain('````text');
    expect(body.filter((l) => l === '````')).toHaveLength(1);
  });

  it('flattens a JSON.parse failure quoted into the abstention', () => {
    const path = writeAt(join(dir, `${FORGE}.json`), '{');
    const r = runCapture('node', [script('harness-report-summary.mjs'), path]);
    expect(r.status).toBe(3);
    expectNoForgery(r.output, 1);
  });

  it('flattens a forged arch violation detail', () => {
    const arch = writeAt(
      join(dir, 'arch.json'),
      JSON.stringify({
        passed: false,
        newViolations: [{ file: DIRTY, detail: DIRTY }],
        regressions: [],
        totalViolations: 1,
      }),
    );
    const path = writeAt(
      join(dir, 'report.json'),
      JSON.stringify({
        checks: [{ name: 'arch', status: 'fail', issues: [], durationMs: 1 }],
        summary: {},
      }),
    );
    const r = runCapture(
      'node',
      [script('harness-report-summary.mjs'), path, '--arch', arch],
      { env: { ...process.env, HARNESS_CLI_VERSION: '14.1.1' } },
    );
    expect(r.status).toBe(1);
    expectNoForgery(r.output, 1);
  });
});

describe('agent-definitions-drift.mjs / gemini-commands-drift.mjs', () => {
  const GENERATOR = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv;
if (argv.includes('--version')) { console.log(process.env.FAKE_VERSION || '14.1.1'); process.exit(0); }
if (process.env.FAKE_GEN === 'crash') { console.error(${JSON.stringify(DIRTY)}); process.exit(1); }
const o = argv.indexOf('--output');
if (o === -1) {
  for (const [host, file] of [['gemini-cli', 'real.toml'], ['claude-code', 'real.md']]) {
    const d = path.join('agents', 'commands', host, 'harness');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, file), 'x\\n');
    if (host === 'claude-code') fs.writeFileSync(path.join(d, 'review-and-merge.md'), 'x');
  }
  process.exit(0);
}
for (const host of argv[argv.indexOf('--platforms') + 1].split(',')) {
  fs.mkdirSync(path.join(argv[o + 1], host), { recursive: true });
  fs.writeFileSync(path.join(argv[o + 1], host, 'real.md'), 'x\\n');
}
`;
  const drift = (
    name: string,
    env: NodeJS.ProcessEnv = {},
    args: string[] = [],
  ) => {
    const gen = writeAt(join(dir, 'fake-harness.cjs'), GENERATOR);
    writeAt(
      join(dir, 'agents', 'skills', 'claude-code', 'demo', 'SKILL.md'),
      '',
    );
    chmodSync(gen, 0o755);
    return runCapture('node', [script(name), '--root', dir, ...args], {
      env: { ...process.env, HARNESS_BIN: gen, ...env },
    });
  };

  it('agent definitions: a forged committed file name is one ::error', () => {
    writeAt(
      join(dir, 'agents', 'agents', 'claude-code', `${DIRTY_NAME}.md`),
      'x',
    );
    const r = drift('agent-definitions-drift.mjs');
    expect(r.status).toBe(1);
    expectNoForgery(r.output, 1);
  });

  it.each([
    ['gemini-cli', 'toml'],
    ['claude-code', 'md'],
  ])(
    '%s commands: a forged committed file name is one ::error',
    (host, ext) => {
      const committed = (platform: string, file: string) =>
        writeAt(
          join(dir, 'agents', 'commands', platform, 'harness', file),
          'x\n',
        );
      committed('gemini-cli', 'real.toml');
      committed('claude-code', 'real.md');
      committed(host, `${DIRTY_NAME}.${ext}`);
      const r = drift('gemini-commands-drift.mjs');
      expect(r.status).toBe(1);
      expect(r.output).toMatch(/ {2}stale: /);
      expectNoForgery(r.output, 1);
    },
  );

  it('commands: a forged generator version cannot open a runner command', () => {
    const FAKE_VERSION = '14.1.1 ##[error]forged';
    for (const args of [['--write'], []]) {
      const r = drift('gemini-commands-drift.mjs', { FAKE_VERSION }, args);
      expect(r.status, r.output).toBe(0);
      expect(r.output).toContain('forged');
      expect(r.output).not.toContain('##[');
    }
  });

  it.each(['agent-definitions-drift.mjs', 'gemini-commands-drift.mjs'])(
    '%s: forged generator stderr in the abstention prints no command',
    (name) => {
      const r = drift(name, { FAKE_GEN: 'crash' });
      expect(r.status).toBe(3);
      expectNoForgery(r.output, 0);
    },
  );
});

describe('test-duration-ratchet.mjs', () => {
  it('flattens a forged report path in the abstention', () => {
    const r = runCapture('node', [
      script('test-duration-ratchet.mjs'),
      '--report',
      join(dir, DIRTY),
    ]);
    expect(r.status).toBe(3);
    expectNoForgery(r.output, 1);
  });
});

describe('check_doc_fences.mjs', () => {
  it('flattens forged fence text', () => {
    writeAt(join(dir, 'docs', 'a.md'), `\`\`\`js\nx\n\`\`\`${DIRTY}\n`);
    const r = spawnSync(
      process.execPath,
      [script('check_doc_fences.mjs'), '--root', dir],
      { encoding: 'utf8' },
    );
    expect(r.status).toBe(1);
    expectNoForgery(`${r.stdout}${r.stderr}`, 0);
  });
});

describe('backfill-type-labels.mjs', () => {
  it('flattens a forged issue title in the dry run', () => {
    const issues = writeAt(
      join(dir, 'issues.json'),
      JSON.stringify([
        {
          number: 1,
          title: `fix: ${DIRTY}`,
          body: '',
          labels: [{ name: 'harness-managed' }],
        },
      ]),
    );
    const r = runCapture('node', [
      script('backfill-type-labels.mjs'),
      '--issues-json',
      issues,
    ]);
    expect(r.status).toBe(0);
    expectNoForgery(r.output, 0);
    expect(r.stdout).toMatch(/#1 {2}\+/);
  });
});

describe('skill-surface-verdict.mjs (was dogfood.yml inline node -e)', () => {
  const run = (surfaces: unknown) => {
    const path = writeAt(join(dir, 'surfaces.json'), JSON.stringify(surfaces));
    return runCapture('node', [script('skill-surface-verdict.mjs'), path]);
  };
  const half = (findings: unknown[], abstained = false) => ({
    checked: 1,
    abstained,
    findings,
  });

  it('one ::warning per finding, however its detail is written', () => {
    const r = run({
      surfaces: half([{ kind: DIRTY, skill: DIRTY, detail: DIRTY }]),
      examples: { ...half([]), skipped: [], illustrative: 0 },
    });
    expect(r.status).toBe(0);
    // the finding's warning, plus the example-denominator notice
    expectNoForgery(r.output, 2);
    expect(commands(r.stdout)[0]).toMatch(/^::warning title=src\/a\.ts /);
  });

  it('keeps the abstention verdict: a collapsed half exits 1', () => {
    const r = run({
      surfaces: half([], true),
      examples: { ...half([]), skipped: [], illustrative: 0 },
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^::error title=Skill surface check abstained::/m);
  });
});
