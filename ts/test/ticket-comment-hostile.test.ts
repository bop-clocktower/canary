/**
 * #1964: `ticket-update` posts its run comment inert, on GitHub and on Jira.
 *
 * Every field but the counts comes from the `--result` JSON or `CANARY_ENV`,
 * which a test run or an adopter's pipeline writes. On GitHub the body is
 * Markdown, so a test title could post a live mention, `#N`, link or image
 * under the operator's token. On Jira the body is one ADF text node (REST v3),
 * where wiki markup never renders; there each value is only made one plain
 * line, so `{noformat}` and backslashes never show up in the ticket.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { RunSummary, TicketUpdater } from '../src/core/ticket-updater.js';
import type { HttpClient } from '../src/core/workflow-discovery.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
} from './hostile-text-testkit.js';

type Init = ConstructorParameters<typeof RunSummary>[0];

const BASE: Init = {
  suite_name: 'challenge-tests',
  env: 'stage',
  result: 'FAIL',
  passed: 1,
  total: 2,
  flaky_count: 0,
  duration_s: 12.5,
  test_file: 'tests/challenge.spec.ts',
  report_url: 'https://reports.example.com/run/42',
  passed_names: ['login works'],
  failed_names: [['checkout totals', 'assertion_error']],
};

/** Every repository-sourced field planted with `value`. */
function hostileSummary(value: string, extra: Partial<Init> = {}): RunSummary {
  return new RunSummary({
    ...BASE,
    suite_name: value,
    env: value,
    test_file: value,
    report_url: value,
    passed_names: [value],
    failed_names: [[value, value]],
    ...extra,
  });
}

const WIKI = '[x|https://e.test] !https://e.test/i.png! [~admin] {code}y{code}';

describe('ticket-update GitHub comment, hostile text (#1964)', () => {
  const updater = new TicketUpdater();

  it('carries the Markdown probe in every field inert', () => {
    expectInertMarkdown(updater.buildComment(hostileSummary(MD_PROBE)));
  });

  it('carries the escape-sequence probe in every field inert', () => {
    expectInert(updater.buildComment(hostileSummary(HOSTILE)));
  });

  it('neutralises a count the result JSON supplied as text', () => {
    const counts = { passed: MD_PROBE, flaky_count: MD_PROBE } as never;
    expectInertMarkdown(updater.buildComment(hostileSummary('a', counts)));
  });

  it('keeps a test file with a backtick run inside one code span', () => {
    const body = updater.buildComment(hostileSummary('a ``b`` @octocat'));
    expect(body).toContain('Test file: ```a ``b`` @octocat```');
    expectInertMarkdown(body);
  });

  it('renders an http(s) report URL as an autolink, anything else as code', () => {
    const ok = updater.buildComment(new RunSummary(BASE));
    expect(ok).toContain('Report: <https://reports.example.com/run/42>');
    const js = new RunSummary({ ...BASE, report_url: 'javascript:alert(1)' });
    expect(updater.buildComment(js)).toContain('Report: `javascript:alert(1)`');
  });

  it('renders ordinary values unchanged (control)', () => {
    const body = updater.buildComment(new RunSummary(BASE));
    expect(body).toContain('Canary Test Run \u2014 challenge-tests');
    expect(body).toContain('Environment: stage');
    expect(body).toContain('Result: FAIL (1/2 tests)');
    expect(body).toContain('Test file: `tests/challenge.spec.ts`');
    expect(body).toContain('  \u2713 login works');
    expect(body).toContain('  \u2717 checkout totals \u2014 assertion\\_error');
  });
});

describe('ticket-update Jira comment, hostile text (#1964)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  /** Post a live Jira comment and return the ADF document it sent. */
  async function postedDoc(summary: RunSummary): Promise<{
    type: string;
    content: { type: string; content: Record<string, unknown>[] }[];
  }> {
    const dir = join(mkdtempSync(join(tmpdir(), 'tc-')), '.canary');
    mkdirSync(dir, { recursive: true });
    dirs.push(dir);
    vi.stubEnv('ATLASSIAN_URL', 'https://j.example.com');
    vi.stubEnv('ATLASSIAN_USER', 'u@example.com');
    vi.stubEnv('ATLASSIAN_TOKEN', 't');
    const bodies: string[] = [];
    const http: HttpClient = async (req) => {
      bodies.push(String(req.body));
      return { ok: true, status: 201, text: '' };
    };
    const updater = new TicketUpdater(dir, { http });
    summary.ticket_key = 'ACME-1';
    summary.linkage_source = 'frontmatter';
    await updater.update(summary, { commentOnly: true });
    expect(bodies).toHaveLength(1);
    return JSON.parse(bodies[0]!).body;
  }

  it('posts wiki markup as the literal text of one unmarked ADF node', async () => {
    const doc = await postedDoc(hostileSummary(WIKI));
    expect(doc.content).toHaveLength(1);
    expect(doc.content[0]!.type).toBe('paragraph');
    const nodes = doc.content[0]!.content;
    expect(nodes).toHaveLength(1);
    expect(Object.keys(nodes[0]!).sort()).toEqual(['text', 'type']);
    expect(nodes[0]!['type']).toBe('text');
    // No mention, media or link node can come out of a text node, so the
    // markup stays characters; and nothing Markdown-escaped it either.
    expect(nodes[0]!['text']).toContain(`Environment: ${WIKI}`);
  });

  it('carries the escape-sequence probe inert', async () => {
    const doc = await postedDoc(hostileSummary(HOSTILE));
    expectInert(String(doc.content[0]!.content[0]!['text']));
  });

  it('builds the Jira body without Markdown escapes (control)', () => {
    const body = new TicketUpdater().buildComment(new RunSummary(BASE), 'jira');
    expect(body).toContain('Test file: tests/challenge.spec.ts');
    expect(body).toContain('Report: https://reports.example.com/run/42');
    expect(body).toContain('  \u2717 checkout totals \u2014 assertion_error');
  });
});
