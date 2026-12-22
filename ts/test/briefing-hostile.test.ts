/**
 * #1964: `canary briefing` posts and prints its charter inert.
 *
 * Unit paths come from the PR's diff, and the judged text (mission, verify
 * items, edge cases, dropped items) from a skill that reads PR content, so a
 * PR can steer both into the sticky comment. A path is a fence-safe code span
 * and judged text is escaped Markdown. The stdout fallback keeps its lines
 * with every hidden character shown, and a `::warning::` notice is one
 * workflow command however its reason was worded.
 */
import { describe, expect, it } from 'vitest';

import { renderCharter } from '../src/briefing/charter.js';
import { emitCharter } from '../src/briefing/deliver.js';
import type { BriefingFacts } from '../src/briefing/facts.js';
import type { JudgmentResult } from '../src/briefing/judgment.js';
import { FakeGitHubClient } from '../src/guardian/pr-comment.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
  expectNoRaw,
} from './hostile-text-testkit.js';

function facts(path: string): BriefingFacts {
  return {
    schema_version: 1,
    provenance: `Diff: \`${path}...HEAD\` (2 files, via --diff)`,
    coverage: { status: 'verified' },
    risk_ranking: 'available',
    inventory: 'available',
    units: [
      {
        path,
        added_ranges: [[1, 3]],
        coverage: 'uncovered',
        execution_evidence: '0 of 3 added lines executed',
        imported_by: [path],
        uncovered_lines: [2],
      },
      {
        path,
        added_ranges: [[4, 4]],
        coverage: 'unknown',
        execution_evidence: null,
        imported_by: null,
        uncovered_lines: [],
      },
    ],
    skipped: [{ path, reason: 'test file' }],
  };
}

function judgment(text: string, cite: string): JudgmentResult {
  return {
    mission: text,
    verify: [{ text, cite }],
    edge_cases: [{ text, cite, category: 'Boundary values' }],
    dropped: [{ section: 'verify', text, cite, reason: 'no citation' }],
  };
}

const charter = (value: string): string =>
  renderCharter(facts(value), judgment(value, `${value}:2`));

describe('briefing charter, hostile text (#1964)', () => {
  it('carries the Markdown probe in a unit path and judged text inert', () => {
    expectInertMarkdown(charter(MD_PROBE));
  });

  it('carries the escape-sequence probe inert', () => {
    expectInert(charter(HOSTILE));
  });

  it('renders ordinary values unchanged (control)', () => {
    const out = renderCharter(
      facts('src/a.ts'),
      judgment('Check the empty cart', 'src/a.ts:2'),
    );
    // mdProse keeps guardian's own span; `\(` renders as `(`.
    expect(out).toContain('Diff: `src/a.ts...HEAD` \\(2 files, via --diff\\)');
    expect(out).toContain('| `src/a.ts` | 0 of 3 added lines executed |');
    expect(out).toContain('**Mission:** Check the empty cart');
    expect(out).toContain('- [ ] Check the empty cart (`src/a.ts:2`)');
    expect(out).toContain(
      '- `src/a.ts` line 2 \u{2014} measured, not executed',
    );
    expect(out).toContain('- `src/a.ts` \u{2014} test file');
    expect(out).toContain('- Dropped verify item "Check the empty cart"');
  });
});

const PR_ENV = {
  GITHUB_REPOSITORY: 'o/r',
  GITHUB_REF: 'refs/pull/7/merge',
} as NodeJS.ProcessEnv;

/** Run `emitCharter --comment` against `client`; return stdout and stderr. */
async function deliver(
  client: FakeGitHubClient,
  value: string,
): Promise<{ out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  await emitCharter(
    facts(value),
    { comment: true },
    {
      out: (s) => out.push(s),
      err: (s) => err.push(s),
      env: PR_ENV,
      buildCommentClient: () => client,
    },
  );
  return { out, err };
}

describe('briefing delivery, hostile text (#1964)', () => {
  it('prints the stdout fallback with its lines kept and nothing hidden', async () => {
    const client = new FakeGitHubClient({ deny_writes: true });
    const { out } = await deliver(client, HOSTILE);
    expectNoRaw(out.join('\n'));
    expect(out[0]).toContain('## Test charter (advisory, not a gate)');
  });

  it('emits exactly one workflow command for a hostile failure reason', async () => {
    const client = new FakeGitHubClient();
    client.listComments = async () => {
      throw new Error('boom 100%\r\n::error::forged\n::set-output name=x::y');
    };
    const { out } = await deliver(client, 'src/a.ts');
    const commands = out
      .join('\n')
      .split('\n')
      .filter((l) => l.startsWith('::'));
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatch(/^::warning::canary briefing: could not post/);
    expect(commands[0]).toContain('boom 100%25 ::error::forged');
  });

  it('keeps an ordinary notice unchanged (control)', async () => {
    const client = new FakeGitHubClient({ deny_writes: true });
    const { out } = await deliver(client, 'src/a.ts');
    expect(out.at(-1)).toBe(
      '::warning::canary briefing: token lacks write permission on PR ' +
        'comments (HTTP 403) \u{2014} charter printed to stdout instead',
    );
  });
});
