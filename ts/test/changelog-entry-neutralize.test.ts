/**
 * PR-author text in `scripts/check_changelog_entry.mjs` output (#1957,
 * CWE-150).
 *
 * The PR title and the PR body are written by whoever opens the PR. They reach
 * the Actions log (the `::notice` opt-out line, the `::error` abstention) and
 * the job summary, which GitHub renders as Markdown. Handling only CR, LF and
 * `%` let ESC/OSC 8, C1, bidi and zero-width characters through raw, and a
 * title that fails the Conventional Commit regex went into the summary as live
 * Markdown: `<img>` rendered and `@org/team` linked.
 *
 * The policy is ADR 0051's: `plain` on every log line, `md` on anything the
 * summary renders.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'check_changelog_entry.mjs');
const LIB = join(REPO_ROOT, 'scripts', 'lib', 'changelog-entry.mjs');

interface Result {
  verdict: string;
  reason: string;
  type?: string | null;
}
interface Module {
  assess: (args: {
    title: unknown;
    body: unknown;
    read: () => unknown;
  }) => Result;
  render: (result: Result) => {
    stdout: string[];
    summary: string[];
    exitCode: number;
  };
}

const mod = {
  ...(await import(pathToFileURL(LIB).href)),
  ...(await import(pathToFileURL(SCRIPT).href)),
} as Module;

const ESC = '\u001b';
const BEL = '\u0007';
// OSC 8 hyperlink, screen clear, C1 CSI, RTL override, zero-width space.
const PAYLOAD =
  `${ESC}]8;;https://e.test${BEL}click${ESC}]8;;${BEL} ${ESC}[2J ` +
  '\u009b31m \u202erev \u200bzw';

/** Every control (but LF) and format character, the classes #1957 names. */
const HOSTILE = /[\p{Cf}\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

const read = () => ({
  changedFiles: ['ts/src/x.ts'],
  changelog: '# Changelog\n\n## [Unreleased]\n\n## [1.0.0]\n',
  diff: '',
  errors: {},
});

describe('the opt-out ::notice line (PR body)', () => {
  it('carries no ESC, OSC 8, C1, bidi or zero-width character', () => {
    const result = mod.assess({
      title: 'feat: add a thing',
      body: `Changelog: none — ${PAYLOAD}`,
      read,
    });
    expect(result.verdict).toBe('opted-out');

    const line = mod.render(result).stdout.join('\n');

    expect(line).toMatch(/^::notice /);
    expect(line).not.toMatch(HOSTILE);
    expect(line).toContain('click');
    expect(line).toContain('rev zw');
  });
});

describe('the abstain branch (PR title)', () => {
  const title = `<img src=//x> @org/team #12 [a](https://e.test) ${PAYLOAD}`;
  const result = mod.assess({ title, body: '', read });

  it('abstains on a title that is not a Conventional Commit', () => {
    expect(result.verdict).toBe('abstain');
  });

  it('writes the ::error line with no hostile character', () => {
    const line = mod.render(result).stdout.join('\n');
    expect(line).toMatch(/^::error /);
    expect(line).not.toMatch(HOSTILE);
  });

  it('writes the title into the job summary as inert Markdown', () => {
    const summary = mod.render(result).summary.join('\n');

    expect(summary).not.toMatch(HOSTILE);
    // No raw HTML tag, mention, issue reference, link or autolink survives.
    expect(summary).not.toMatch(/(?<!\\)<img/);
    expect(summary).not.toMatch(/(?<![\\[])@org/);
    expect(summary).not.toMatch(/(?<!\\)#12/);
    expect(summary).not.toMatch(/(?<!\\)\[a(?<!\\)\]/);
    expect(summary).not.toContain('https://');
    // The text is still there for the author to read.
    expect(summary).toContain('img src=');
    expect(summary).toContain('org/team');
  });

  it('keeps the trusted Markdown of the summary heading', () => {
    const summary = mod.render(result).summary;
    expect(summary[0]).toBe('### CHANGELOG entry');
    expect(summary.join('\n')).toContain('**ABSTAINED:**');
  });
});

describe('the CLI end to end', () => {
  const dir = mkdtempSync(join(tmpdir(), 'changelog-neutralize-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('neither stdout nor $GITHUB_STEP_SUMMARY carries the raw title', () => {
    const summaryFile = join(dir, 'summary.md');
    const out = runCapture(process.execPath, [SCRIPT], {
      cwd: dir,
      env: {
        ...process.env,
        PR_TITLE: `<img src=//x> @org/team ${PAYLOAD}`,
        PR_BODY: '',
        GITHUB_STEP_SUMMARY: summaryFile,
      },
    });

    expect(out.status).toBe(3);
    expect(out.stdout).not.toMatch(HOSTILE);
    const summary = readFileSync(summaryFile, 'utf8');
    expect(summary).not.toMatch(HOSTILE);
    expect(summary).not.toMatch(/(?<!\\)<img/);
    expect(summary).not.toMatch(/(?<![\\[])@org/);
  });
});
