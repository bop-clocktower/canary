/**
 * #2110: the default Jira transport against a real local server.
 *
 * Every request here goes to a server this file starts on 127.0.0.1, and the
 * credentials are obviously fake. The `jiraAuth` seam is replaced, so no
 * ATLASSIAN_* variable of the machine is read.
 */
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TicketUpdater } from '../src/core/ticket-updater.js';
import {
  defaultHttpClient,
  WorkflowDiscovery,
} from '../src/core/workflow-discovery.js';
import type { HttpClient } from '../src/core/workflow-discovery.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const AUTH = { Authorization: 'Basic ZmFrZTpmYWtl' };
/** The old client waited for ever, so a hang has to fail the test quickly. */
const HANG = { timeout: 5_000 };

let server: Server;
let base = '';
let seen: string[] = [];
let handle: (req: IncomingMessage, res: ServerResponse) => void;

beforeEach(async () => {
  seen = [];
  server = createServer((req, res) => {
    seen.push(
      `${req.method} ${req.url} auth=${'authorization' in req.headers}`,
    );
    handle(req, res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

/** Redirects every path but `/landing`, which answers 200. */
function redirectTo(status: number, location: string): typeof handle {
  return (req, res) => {
    if (req.url === '/landing') res.end('{"landed":true}');
    else res.writeHead(status, { Location: location }).end('moved');
  };
}

/** A ticket updater whose Jira is the local server. */
function localUpdater(http: HttpClient): TicketUpdater {
  const updater = new TicketUpdater('.canary-none', { http });
  updater.jiraAuth = () => [base, AUTH.Authorization];
  return updater;
}

describe('timeout (#2110)', () => {
  it('gives up on a server that never answers', HANG, async () => {
    handle = () => {};
    await expect(
      defaultHttpClient({ url: base, timeout: 0.05 }),
    ).rejects.toThrow(/timeout/);
    expect(seen).toHaveLength(1);
  });

  it('gives up on a body that never ends', HANG, async () => {
    handle = (_req, res) => void res.writeHead(200).write('{"half":');
    await expect(
      defaultHttpClient({ url: base, timeout: 0.05 }),
    ).rejects.toThrow(/timeout/);
  });

  it('reads the timeout as seconds', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    handle = (_req, res) => void res.end('ok');
    try {
      await defaultHttpClient({ url: base, timeout: 10 });
      expect(spy.mock.calls).toEqual([[10_000]]);
    } finally {
      spy.mockRestore();
    }
  });

  it('a hung Jira fails the comment and the status read', HANG, async () => {
    handle = () => {};
    const asked: Array<number | undefined> = [];
    const updater = localUpdater((req) => {
      asked.push(req.timeout);
      return defaultHttpClient({ ...req, timeout: 0.05 });
    });
    const auth = AUTH.Authorization;
    expect(await updater.postJiraComment('PROJ-1', 'body', false)).toBe(false);
    expect(await updater.jiraCurrentStatus(base, auth, 'PROJ-1')).toBeNull();
    expect(
      await updater.jiraFindTransition(base, auth, 'PROJ-1', 'Done'),
    ).toBeUndefined();
    expect(await updater.jiraDoTransition(base, auth, 'PROJ-1', '1')).toBe(
      false,
    );
    expect(asked).toEqual([10, 10, 10, 10]);
  });
});

describe('redirects on an authenticated call (#2110)', () => {
  it.each([301, 302, 303, 307, 308])('refuses a same-origin %i', async (s) => {
    handle = redirectTo(s, '/landing');
    const res = await defaultHttpClient({ url: `${base}/a`, headers: AUTH });
    expect(res).toMatchObject({ ok: false, status: s });
    expect(res.text).toContain('redirects are not followed');
    expect(seen).toEqual(['GET /a auth=true']);
  });

  it('knows the header in any case', async () => {
    handle = redirectTo(302, '/landing');
    const headers = { authorization: AUTH.Authorization };
    expect((await defaultHttpClient({ url: base, headers })).ok).toBe(false);
    expect(seen).toHaveLength(1);
  });

  it('does not call a comment posted when it was redirected', async () => {
    handle = redirectTo(302, '/landing');
    const updater = localUpdater(defaultHttpClient);
    expect(await updater.postJiraComment('PROJ-1', 'body', false)).toBe(false);
    expect(seen).toEqual(['POST /rest/api/3/issue/PROJ-1/comment auth=true']);
  });

  it('tells `workflow discover` what to set', async () => {
    handle = redirectTo(302, '/landing');
    await expect(
      new WorkflowDiscovery('.canary-none').jiraGet(`${base}/x`, AUTH),
    ).rejects.toThrow(/Jira API error 302 .*set ATLASSIAN_URL to the address/);
  });

  it('still follows one without credentials', async () => {
    handle = redirectTo(302, '/landing');
    const res = await defaultHttpClient({ url: `${base}/a` });
    expect(res).toEqual({ ok: true, status: 200, text: '{"landed":true}' });
  });

  it('keeps the body of an ordinary error', async () => {
    handle = (_req, res) => void res.writeHead(404).end('no such issue');
    const res = await defaultHttpClient({ url: base, headers: AUTH });
    expect(res).toEqual({ ok: false, status: 404, text: 'no such issue' });
  });
});

describe('workflow discover --project (#2110)', () => {
  const JIRA = 'https://jira.example.test';

  /** Runs discover against recording stubs; returns what it asked for. */
  async function discover(project: string) {
    const urls: string[] = [];
    const http: HttpClient = async (req) => {
      urls.push(req.url);
      return { ok: true, status: 200, text: '[]' };
    };
    const gh: string[] = [];
    const subprocess = (cmd: string[]) => {
      gh.push(cmd.slice(0, 3).join(' '));
      return { returncode: 1, stdout: '', stderr: '' };
    };
    const dir = mkTmp();
    const env = {
      ATLASSIAN_URL: JIRA,
      ATLASSIAN_USER: 'user',
      ATLASSIAN_TOKEN: 'token-redacted',
    };
    try {
      const argv = ['workflow', 'discover', '--dry-run', '--project', project];
      const wd = new WorkflowDiscovery(dir, { http, subprocess });
      const res = await invokeCanary(argv, {
        cwd: dir,
        env,
        deps: { makeWorkflowDiscovery: () => wd },
      });
      return { urls, gh, code: res.code, out: res.stdout + res.stderr };
    } finally {
      rmTmp(dir);
    }
  }

  it.each([
    'PROJ?expand=x',
    'PROJ#x',
    '..',
    '.',
    '%2e%2e',
    '..\\..\\myself',
    'PROJ OR project = X',
    'PROJ-1',
    'PROJ\n',
    '\u0440ROJ',
  ])('sends nothing for %j', async (project) => {
    const { urls, code, out } = await discover(project);
    expect(urls).toEqual([]);
    expect(code).toBe(1);
    expect(out).toContain('is not a Jira project key');
  });

  it.each(['PROJ', 'A_1', 'proj', '10001'])('still asks for %s', async (p) => {
    const { urls, code } = await discover(p);
    expect(urls).toEqual([`${JIRA}/rest/api/3/project/${p}/issuetypes`]);
    expect(code).toBe(0);
  });

  it.each([
    '../user',
    'owner/..',
    'owner/.',
    'owner/../../user',
    'owner/repo/issues',
    'owner/repo?x=1',
    'owner/repo#x',
    'owner/%2e%2e',
    'owner/re po',
    'owner/repo\n',
    'own.er/repo',
    '/repo',
    'owner/',
    'https://github.com/owner/repo',
  ])('runs no gh for %j', async (project) => {
    const { urls, gh, code, out } = await discover(project);
    expect([...gh, ...urls]).toEqual([]);
    expect(code).toBe(1);
    expect(out).toContain('is not a GitHub repository');
  });

  it.each([
    'owner/repo',
    'o-w/r.e_p-o',
    'o_w/a..b',
    'o/.github',
    'o/-r',
    '1/2',
  ])('still asks gh for %s', async (slug) => {
    const { gh, code } = await discover(slug);
    expect(gh).toEqual([`gh api repos/${slug}/projects`]);
    expect(code).toBe(0);
  });
});
