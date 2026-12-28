/**
 * Security audit pass 2, findings A2 and A5: where Jira credentials may go.
 *
 * A2 (CWE-522/918): `.canary/workflow-<KEY>.json` is committed to the repo, so
 * its `atlassian_url` is repo-controlled. It used to win over `ATLASSIAN_URL`,
 * so a PR could point ticket-update at any host -- over plain http, too -- and
 * CI would send it `ATLASSIAN_USER:ATLASSIAN_TOKEN` as Basic auth. Credentials
 * now go only to the origin (scheme + host + port) the operator set in
 * `ATLASSIAN_URL`, and only over https.
 *
 * A5 (CWE-20/918): a ticket key from test-file frontmatter was any `\S+`, and
 * the transition ran for every key shape, so `../x` or `ABC-1?x=` reached the
 * Jira URL raw. Every Jira call now needs a Jira-shaped key.
 *
 * The HTTP layer is a recording stub: nothing here leaves the process, and the
 * credentials are obviously fake.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  jiraAuth,
  RunSummary,
  TicketUpdater,
} from '../src/core/ticket-updater.js';
import type { HttpClient } from '../src/core/workflow-discovery.js';
import { invokeCanary } from './canary-cli-testkit.js';

const ENV = 'https://jira.example.test';
const FAKE = { ATLASSIAN_USER: 'user', ATLASSIAN_TOKEN: 'token-redacted' };
const ENV_KEYS = ['ATLASSIAN_URL', 'ATLASSIAN_USER', 'ATLASSIAN_TOKEN'];

interface Call {
  url: string;
  method: string;
  authorization: string | undefined;
}

/** A Jira that answers every call happily and remembers each one. */
function recordingJira(): { http: HttpClient; calls: Call[] } {
  const calls: Call[] = [];
  const http = (async (req: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
  }) => {
    calls.push({
      url: req.url,
      method: req.method ?? 'GET',
      authorization: req.headers?.['Authorization'],
    });
    const body = req.url.includes('?fields=status')
      ? { fields: { status: { name: 'In QA' } } }
      : { transitions: [{ id: '31', to: { name: 'QA Passed' } }] };
    return { ok: true, status: 200, text: JSON.stringify(body) };
  }) as unknown as HttpClient;
  return { http, calls };
}

let dirs: string[] = [];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function setEnv(url: string | undefined): void {
  process.env['ATLASSIAN_USER'] = FAKE.ATLASSIAN_USER;
  process.env['ATLASSIAN_TOKEN'] = FAKE.ATLASSIAN_TOKEN;
  if (url !== undefined) process.env['ATLASSIAN_URL'] = url;
}

/** A `.canary` dir with a PROJ mapping whose `atlassian_url` is `stored`. */
function canaryWith(stored: string | undefined, project = 'PROJ'): string {
  const root = mkdtempSync(join(tmpdir(), 'jira-origin-'));
  dirs.push(root);
  const dir = join(root, '.canary');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `workflow-${project}.json`),
    JSON.stringify({
      project_key: project,
      source: 'jira',
      discovered_at: '2026-01-01T00:00:00+00:00',
      issue_types: [],
      semantic_roles: {
        qa_passed: { status_name: 'QA Passed', issue_type: 'Story' },
      },
      role_annotations_confirmed: true,
      ...(stored !== undefined ? { atlassian_url: stored } : {}),
    }),
    'utf-8',
  );
  return dir;
}

function summary(overrides: Record<string, unknown> = {}): RunSummary {
  return new RunSummary({
    suite_name: 's',
    env: 'stage',
    result: 'PASS',
    passed: 1,
    total: 1,
    flaky_count: 0,
    duration_s: 1,
    test_file: '',
    report_url: null,
    passed_names: ['t'],
    failed_names: [],
    ticket_key: 'PROJ-1',
    project_key: 'PROJ',
    linkage_source: 'flag',
    ...overrides,
  } as ConstructorParameters<typeof RunSummary>[0]);
}

async function runUpdate(
  dir: string,
  opts: { dryRun?: boolean; summary?: RunSummary } = {},
) {
  const { http, calls } = recordingJira();
  const updater = new TicketUpdater(dir, { http });
  const result = await updater.update(opts.summary ?? summary(), {
    dryRun: opts.dryRun ?? false,
  });
  return { result, calls, text: result.messages.join('\n') };
}

// -- A2 --------------------------------------------------------------------

describe('A2: credentials go only to the ATLASSIAN_URL origin, over https', () => {
  it.each([
    [
      'a different host',
      'https://evil.example.test',
      'https://evil.example.test',
    ],
    ['plain http', 'http://jira.example.test', 'http://jira.example.test'],
    [
      'a different port',
      'https://jira.example.test:8443',
      'https://jira.example.test:8443',
    ],
  ])(
    'refuses a stored atlassian_url on %s, naming both origins, and calls nothing',
    async (_name, stored, storedOrigin) => {
      setEnv(ENV);
      const dir = canaryWith(stored);

      const [baseUrl, header, refusal] = jiraAuth('PROJ', dir);
      expect(baseUrl).toBeNull();
      // The credential header is never built for a refused origin.
      expect(header).toBeNull();
      expect(refusal).toContain(storedOrigin);
      expect(refusal).toContain(ENV);

      const { result, calls, text } = await runUpdate(dir);
      expect(calls).toEqual([]);
      expect(result.comment_posted).toBe(false);
      expect(result.transition.attempted).toBe(false);
      expect(text).toContain(storedOrigin);
      expect(text).toContain(ENV);
      // A refusal is a failure the operator must fix, not a quiet abstention.
      expect(result.comment_credentials_missing).toBe(false);
      expect(result.transition.credentials_missing).toBe(false);
    },
  );

  it('a dry run predicts the refusal instead of promising a comment', async () => {
    setEnv(ENV);
    const { result, calls, text } = await runUpdate(
      canaryWith('https://evil.example.test'),
      { dryRun: true },
    );
    expect(calls).toEqual([]);
    expect(result.comment_posted).toBe(false);
    expect(text).not.toContain('Would post comment');
    expect(text).toContain('https://evil.example.test');
  });

  it('refuses an http ATLASSIAN_URL even with no stored url', async () => {
    setEnv('http://jira.example.test');
    const dir = canaryWith(undefined);
    const [baseUrl, header, refusal] = jiraAuth('PROJ', dir);
    expect([baseUrl, header]).toEqual([null, null]);
    expect(refusal).toContain('https');
    const { calls } = await runUpdate(dir);
    expect(calls).toEqual([]);
  });

  it('refuses a stored url when ATLASSIAN_URL is unset, and says how to fix it', async () => {
    setEnv(undefined);
    const dir = canaryWith('https://jira.example.test');
    const [baseUrl, header, refusal] = jiraAuth('PROJ', dir);
    expect([baseUrl, header]).toEqual([null, null]);
    expect(refusal).toContain('https://jira.example.test');
    expect(refusal).toContain('ATLASSIAN_URL');
    const { calls, result } = await runUpdate(dir);
    expect(calls).toEqual([]);
    expect(result.comment_posted).toBe(false);
  });

  it('never echoes a stored url it cannot parse', () => {
    setEnv(ENV);
    const [, , refusal] = jiraAuth('PROJ', canaryWith('not a url\u001b[31m'));
    expect(refusal).toBeTruthy();
    expect(refusal).not.toContain('\u001b');
    expect(refusal).not.toContain('not a url');
  });

  it.each([
    ['no stored url', undefined],
    ['the same origin', 'https://jira.example.test'],
    ['the same origin with a trailing slash', 'https://jira.example.test/'],
    ['the same origin in a different case', 'HTTPS://JIRA.example.test'],
    ['the explicit default port', 'https://jira.example.test:443'],
  ])(
    'allows %s and sends credentials to the env origin',
    async (_n, stored) => {
      setEnv(`${ENV}/`);
      const dir = canaryWith(stored);
      const [baseUrl, header] = jiraAuth('PROJ', dir);
      expect(baseUrl).toBe(ENV);
      expect(header).toBe(
        `Basic ${Buffer.from('user:token-redacted').toString('base64')}`,
      );

      const { result, calls } = await runUpdate(dir);
      expect(result.comment_posted).toBe(true);
      expect(result.transition.succeeded).toBe(true);
      expect(calls.length).toBeGreaterThan(0);
      for (const c of calls) {
        expect(new URL(c.url).origin).toBe(ENV);
        expect(c.authorization).toBe(header);
      }
    },
  );

  it('still reports plain missing credentials as an abstention', async () => {
    const dir = canaryWith(undefined);
    expect(jiraAuth('PROJ', dir)).toEqual([null, null]);
    const { result, calls } = await runUpdate(dir);
    expect(calls).toEqual([]);
    expect(result.comment_credentials_missing).toBe(true);
    expect(result.transition.credentials_missing).toBe(true);
  });
});

// -- A5 --------------------------------------------------------------------

describe('A5: only a Jira-shaped key reaches Jira', () => {
  function testFile(dir: string, key: string): string {
    const path = join(dir, 'case.spec.ts');
    writeFileSync(
      path,
      `# canary:ticket: ${key}\n# canary:project: PROJ\ntest('x', () => {});\n`,
      'utf-8',
    );
    return path;
  }

  it.each(['../x', 'PROJ-1?x=', 'proj-1', 'PROJ-1/../../myself', 'PROJ-1#x'])(
    'a frontmatter key %j makes no Jira call',
    async (key) => {
      setEnv(ENV);
      const dir = canaryWith(undefined);
      const { calls, result } = await runUpdate(dir, {
        summary: summary({
          ticket_key: null,
          project_key: null,
          linkage_source: 'none',
          test_file: testFile(dir, key),
        }),
      });
      expect(calls).toEqual([]);
      expect(result.transition.attempted).toBe(false);
      expect(result.comment_posted).toBe(false);
    },
  );

  it('a valid frontmatter key still comments and transitions', async () => {
    setEnv(ENV);
    const dir = canaryWith(undefined);
    const { calls, result } = await runUpdate(dir, {
      summary: summary({
        ticket_key: null,
        project_key: null,
        linkage_source: 'none',
        test_file: testFile(dir, 'PROJ-1'),
      }),
    });
    expect(result.comment_posted).toBe(true);
    expect(result.transition.succeeded).toBe(true);
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /rest/api/3/issue/PROJ-1/comment',
      'GET /rest/api/3/issue/PROJ-1',
      'GET /rest/api/3/issue/PROJ-1/transitions',
      'POST /rest/api/3/issue/PROJ-1/transitions',
    ]);
  });

  it('accepts an underscore in the project part, as Jira does', async () => {
    setEnv(ENV);
    const dir = canaryWith(undefined, 'MY_PROJ');
    const { calls, result } = await runUpdate(dir, {
      summary: summary({ ticket_key: 'MY_PROJ-7', project_key: 'MY_PROJ' }),
    });
    expect(result.transition.succeeded).toBe(true);
    expect(calls.every((c) => c.url.includes('/issue/MY_PROJ-7'))).toBe(true);
  });

  it('percent-encodes the key in every Jira URL as defence in depth', async () => {
    const { http, calls } = recordingJira();
    const updater = new TicketUpdater(canaryWith(undefined), { http });
    await updater.jiraCurrentStatus(ENV, 'Basic x', 'A/B?c');
    await updater.jiraFindTransition(ENV, 'Basic x', 'A/B?c', 'QA Passed');
    await updater.jiraDoTransition(ENV, 'Basic x', 'A/B?c', '31');
    for (const c of calls) expect(c.url).toContain('/issue/A%2FB%3Fc');
  });
});

// -- writers ---------------------------------------------------------------

describe('A2: `workflow init` stores only an atlassian_url that will be honoured', () => {
  async function init(url: string | null, env: Record<string, string> = {}) {
    const root = mkdtempSync(join(tmpdir(), 'jira-init-'));
    dirs.push(root);
    const args = [
      'workflow',
      'init',
      '--project',
      'PROJ',
      '--qa-passed',
      'Done',
    ];
    if (url !== null) args.push('--atlassian-url', url);
    const res = await invokeCanary(args, { cwd: root, env });
    const file = join(root, '.canary', 'workflow-PROJ.json');
    const stored = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>)[
          'atlassian_url'
        ]
      : 'NO FILE';
    return { res, stored, out: res.stdout + res.stderr };
  }

  it('refuses an http --atlassian-url and writes nothing', async () => {
    const { res, stored, out } = await init('http://jira.example.test');
    expect(res.code).toBe(1);
    expect(stored).toBe('NO FILE');
    expect(out).toContain('https');
  });

  it('refuses an http ATLASSIAN_URL it would otherwise store', async () => {
    const { res, stored } = await init(null, {
      ATLASSIAN_URL: 'http://jira.example.test',
    });
    expect(res.code).toBe(1);
    expect(stored).toBe('NO FILE');
  });

  it('refuses a --atlassian-url on another origin than ATLASSIAN_URL', async () => {
    const { res, stored, out } = await init('https://evil.example.test', {
      ATLASSIAN_URL: ENV,
    });
    expect(res.code).toBe(1);
    expect(stored).toBe('NO FILE');
    expect(out).toContain('https://evil.example.test');
    expect(out).toContain(ENV);
  });

  it('stores a --atlassian-url on the ATLASSIAN_URL origin', async () => {
    const { res, stored } = await init(`${ENV}/`, { ATLASSIAN_URL: ENV });
    expect(res.code).toBe(0);
    expect(stored).toBe(ENV);
  });

  it('stores a --atlassian-url with no ATLASSIAN_URL, and says it must be set to match', async () => {
    const { res, stored, out } = await init(ENV);
    expect(res.code).toBe(0);
    expect(stored).toBe(ENV);
    expect(out).toContain('ATLASSIAN_URL');
  });
});
