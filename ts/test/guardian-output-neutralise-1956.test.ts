/**
 * #1956: PR-controlled text is inert on every guardian surface.
 *
 * A test title, a diff path, a config value and a mutant's source are all text
 * the PR author writes. Before #1956 guardian made C0 visible and escaped `|`,
 * and nothing else: a weak-test title posted a live `@mention`, `#N`, link or
 * `<img>` in the sticky comment under the repo token, and C1, bidi and format
 * characters reached the comment, the job log and the step summary raw. Each
 * case below drives one sink from the issue's table with probe p04's payload.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MutationReport } from '../src/guardian/mutation.js';
import { renderMutationReport } from '../src/guardian/mutation-report.js';
import {
  loadGuardianConfig,
  renderFindings,
} from '../src/guardian/pr-check.js';
import { FakeGitHubClient } from '../src/guardian/pr-comment.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';

// Probe p04 (issue #1956): every Markdown and invisible class in one title.
const TITLE =
  'x @octocat closes #12 [docs](https://e.test) <img src=x> ' +
  '\u202e rev \u200b zw \u009b 2J';
const PATH = 'src/a`b @octocat \u202e .ts';

/** The invisible classes p04 carries, and every other Cc/Cf but a newline. */
const INVISIBLE = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Body text outside every code span: the only text GitHub can link. */
function outsideCode(body: string): string {
  return body.replace(/(`+)[^`][\s\S]*?\1/g, ' ');
}

/** No live mention, issue reference, inline link or raw tag; nothing hidden. */
function expectInert(body: string): void {
  expect(body).not.toMatch(INVISIBLE);
  // Guardian's own permalink is the one link a body may hold.
  const live = outsideCode(body)
    .replace(/<br><sub>|<\/sub>/g, ' ')
    .replace(/\]\(https:\/\/github\.com\/o\/r\/blob\/[0-9a-f]+\//g, ' ');
  expect(live).not.toMatch(/(?<!\\\[)@octocat/);
  expect(live).not.toMatch(/(?<!\\)#12/);
  expect(live).not.toMatch(/(?<!\\)\]\(/);
  expect(live).not.toMatch(/(?<!\\)<img/);
}

type Finding = Parameters<typeof renderFindings>[0][number];

function weakFinding(path: string, title: string): Finding {
  return {
    path,
    unit: path,
    kind: 'weak-test',
    severity: 'low',
    evidence: `added test "${title}" (L1–L2) asserts nothing`,
    suggestion: 'add at least one assertion.',
    fidelity: 'heuristic',
    uncovered_lines: [],
    added_ranges: [[1, 2]],
    suppressed: false,
  } as unknown as Finding;
}

/** A one-file added-lines diff whose path git had to C-quote. */
function addFile(path: string, lines: string[]): string {
  const q = JSON.stringify(path).slice(1, -1);
  return (
    `diff --git "a/${q}" "b/${q}"\nnew file mode 100644\n` +
    `index 0000000..2222222\n--- /dev/null\n+++ "b/${q}"\n` +
    `@@ -0,0 +1,${lines.length} @@\n` +
    lines.map((l) => `+${l}\n`).join('')
  );
}

const WEAK_DIFF = addFile('test/calc.test.ts', [
  `it(${JSON.stringify(TITLE)}, () => {`,
  '  const x = 1;',
  '});',
]);
const HOOK_DIFF = addFile('hooks/a @octocat #12 \u202e\u200b\u009b.sh', [
  '#!/bin/sh',
  'echo hi',
]);

let tmp: string;
let summary: string;
beforeEach(() => {
  tmp = mkTmp();
  summary = join(tmp, 'summary.md');
  writeFileSync(summary, '', 'utf-8');
});
afterEach(() => {
  rmTmp(tmp);
});

describe('the sticky comment (renderFindings, comment mode)', () => {
  it('probe p04: the title and path are inert', () => {
    const body = renderFindings([weakFinding(PATH, TITLE)], 'comment');
    expectInert(body);
    // Still readable: the words survive, only their power is gone.
    expect(body).toContain('octocat');
    expect(body).toContain('docs');
  });

  it('puts the path in a code span its backtick cannot close', () => {
    const body = renderFindings([weakFinding(PATH, 'ok')], 'comment');
    expect(body).toContain('``src/a`b @octocat .ts``');
  });

  it("keeps a suggestion's code span, with its contents made inert", () => {
    const f = {
      ...weakFinding('src/calc.ts', 'ok'),
      suggestion: 'add a test that calls `add`, then `@octocat\u202e #12`.',
    } as Finding;
    const body = renderFindings([f], 'comment');
    expect(body).toContain('add a test that calls `add`, then `@octocat #12`.');
    expectInert(body);
  });

  it('renders an ordinary title and path unchanged', () => {
    const body = renderFindings(
      [weakFinding('test/calc.test.ts', 'adds two numbers')],
      'comment',
    );
    expect(body).toContain('`test/calc.test.ts`');
    expect(body).toContain('added test "adds two numbers"');
  });
});

describe('the fork fallback: a 403 prints the body to the log and summary', () => {
  it('carries the same neutralised body', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--post-comment'],
      {
        input: WEAK_DIFF,
        cwd: tmp,
        env: {
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_REF: 'refs/pull/7/merge',
          GITHUB_TOKEN: 't',
          // Pinned, not inherited: on a CI runner GITHUB_SHA turns the path
          // into a permalink, and that link must be the only one.
          GITHUB_SHA: 'abc123',
        },
        deps: {
          buildCommentClient: () => new FakeGitHubClient({ deny_writes: true }),
        },
      },
    );
    expect(res.stdout).toContain('octocat');
    expectInert(res.stdout);
    expectInert(readFileSync(summary, 'utf-8'));
  });
});

describe('the unverified-code notice', () => {
  it('is inert in the log and the step summary', async () => {
    const res = await invokeGuardian(['pr-check', '--diff', '-'], {
      input: HOOK_DIFF,
      cwd: tmp,
      env: { GITHUB_STEP_SUMMARY: summary },
    });
    expect(res.code).toBe(3);
    // The skipped-paths line is core/gate-result.ts's skippedSuffix (#1993).
    const log = res.stdout
      .split('\n')
      .filter((l) => l.includes('unverified code'));
    expect(log.length).toBeGreaterThan(0);
    for (const line of log) expect(line).not.toMatch(INVISIBLE);
    const md = readFileSync(summary, 'utf-8');
    expect(md).toContain('octocat');
    expectInert(md);
  });
});

describe('the config warning on stderr', () => {
  it('shows a hostile config value with no control or format character', () => {
    const cfg = join(tmp, 'harness.config.json');
    const gate =
      '\u001b]8;;https://e.test\u0007x\u001b]8;;\u0007 \u202e\u009b2J';
    writeFileSync(
      cfg,
      JSON.stringify({ canary: { guardian: { pr: { gate } } } }),
      'utf-8',
    );
    const [, warning] = loadGuardianConfig(cfg);
    expect(warning).toContain('pr.gate');
    expect(warning).not.toMatch(INVISIBLE);
  });

  it('never echoes the bytes of a file JSON.parse rejected', () => {
    const cfg = join(tmp, 'harness.config.json');
    writeFileSync(cfg, '{"a": \u001b[2J\u001b]0;pwned\u0007}', 'utf-8');
    const [, warning] = loadGuardianConfig(cfg);
    expect(warning).toContain('not valid JSON');
    expect(warning).toMatch(/SyntaxError (at position \d+|\(no position)/);
    expect(warning).not.toContain('pwned');
    expect(warning).not.toMatch(INVISIBLE);
  });

  it('reaches stderr neutralised from the pr-check command', async () => {
    mkdirSync(join(tmp, 'cfg'));
    const cfg = join(tmp, 'cfg', 'harness.config.json');
    writeFileSync(cfg, '{"x": \u001b]0;pwned\u0007}', 'utf-8');
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg],
      { input: HOOK_DIFF, cwd: tmp },
    );
    expect(res.stderr).toContain('WARNING');
    expect(res.stderr).not.toContain('pwned');
    expect(res.stderr).not.toMatch(INVISIBLE);
  });
});

describe('the mutation restored-files annotation', () => {
  it('is exactly one workflow command, whatever the file is called', async () => {
    const name = 'src/a\u202e\u200b\u009b2J @octocat.ts';
    for (const [pkg, version] of [
      ['@stryker-mutator/vitest-runner', '10.1.1'],
      ['vitest', '5.1.1'],
    ] as const) {
      const dir = join(tmp, 'ts', 'node_modules', pkg);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }));
    }
    mkdirSync(join(tmp, 'ts', 'src'), { recursive: true });
    writeFileSync(join(tmp, 'ts', name), 'export const a = 1;\n');
    const diff = join(tmp, 'pr.diff');
    writeFileSync(diff, addFile(`ts/${name}`, ['export const a = 1;']));
    const res = await invokeGuardian(
      ['mutation', '--repo-root', tmp, '--diff', diff],
      {
        deps: {
          mutationEngine: {
            countMutants: () =>
              Promise.resolve([{ path: name, line: 1, mutants: 1 }]),
            runStryker: (_config, tsRoot) => {
              writeFileSync(join(tsRoot, name), 'export const a = 0;\n');
              return { code: 1, timedOut: false, detail: 'boom' };
            },
          },
        },
      },
    );
    const commands = res.stderr.split(/\r\n|\r|\n/).filter((l) => /::/.test(l));
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatch(/^::warning::.*octocat.*restored/);
    expect(commands[0]).not.toMatch(INVISIBLE);
  });
});

function report(over: Partial<MutationReport>): MutationReport {
  return {
    verdict: 'survivors',
    generated: 1,
    sampled: 1,
    killed: 0,
    survived: 1,
    timeout: 0,
    noCoverage: 0,
    untested: 0,
    findings: [],
    suppressed: [],
    excludedTests: [],
    ...over,
  } as MutationReport;
}

describe('the mutation report and sticky', () => {
  const finding = {
    path: 'src/a.ts',
    line: 1,
    mutator: 'StringLiteral',
    replacement: `"\u001b[2J${TITLE}"`,
    status: 'survived',
    coveredBy: [TITLE],
  };

  it('has no control or format character in a survivor line', () => {
    const out = renderMutationReport(
      report({ findings: [finding] } as Partial<MutationReport>),
    );
    expect(out).toContain('octocat');
    expectInert(out);
  });

  it('renders an abstain reason and a suppression reason inert', () => {
    const out = renderMutationReport(
      report({
        verdict: 'abstained',
        abstainReason: TITLE,
        suppressed: [{ finding, reason: TITLE }],
      } as Partial<MutationReport>),
    );
    expect(out).toContain('octocat');
    expectInert(out);
  });
});
