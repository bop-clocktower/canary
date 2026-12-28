/**
 * #1413: `ticket-update` reported failed or impossible actions as success.
 *
 * These drive the REAL `TicketUpdater` through the real CLI, with only the HTTP
 * and subprocess seams faked. A faked `UpdateResult` would only prove the exit
 * decision reads a shape the test invented; several of these paths are about
 * what the updater actually returns (an unreachable target reported as
 * attempted, a credential failure indistinguishable from a failed POST).
 *
 * Exit contract: 0 = done, or a safety gate held the transition; 1 = an action
 * failed or would fail; 3 = abstained, no ticket was linked or reachable, or
 * the only action asked for is one a GitHub ticket does not have.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCanaryCommand } from '../src/cli.js';
import { RunSummary, TicketUpdater } from '../src/core/ticket-updater.js';
import type {
  HttpClient,
  SubprocessRun,
} from '../src/core/workflow-discovery.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const CREDS = {
  ATLASSIAN_URL: 'https://jira.example.test',
  ATLASSIAN_USER: 'user',
  ATLASSIAN_TOKEN: 'token',
};

interface JiraBehaviour {
  commentOk?: boolean;
  statusOk?: boolean;
  /** Status names the ticket can move to from where it is now. */
  reachable?: string[];
  transitionOk?: boolean;
}

/** A fake Jira behind the `http` seam; records every call it receives. */
function fakeJira(behaviour: JiraBehaviour = {}): {
  http: HttpClient;
  calls: string[];
} {
  const {
    commentOk = true,
    statusOk = true,
    reachable = ['QA Passed'],
    transitionOk = true,
  } = behaviour;
  const calls: string[] = [];
  const respond = (ok: boolean, body: unknown = {}) => ({
    ok,
    status: ok ? 200 : 500,
    text: JSON.stringify(body),
  });
  const http = (async (req: { url: string; method?: string }) => {
    calls.push(`${req.method} ${req.url}`);
    if (req.url.endsWith('/comment')) return respond(commentOk);
    if (req.url.includes('?fields=status')) {
      return respond(statusOk, { fields: { status: { name: 'In QA' } } });
    }
    if (req.method === 'GET') {
      return respond(true, {
        transitions: reachable.map((name, i) => ({
          id: String(i),
          to: { name },
        })),
      });
    }
    return respond(transitionOk);
  }) as unknown as HttpClient;
  return { http, calls };
}

let tmp: string;
let canaryDir: string;
let passReport: string;

function writeMapping(project: string, atlassianUrl?: string): void {
  writeFileSync(
    join(canaryDir, `workflow-${project}.json`),
    JSON.stringify({
      project_key: project,
      source: 'jira',
      discovered_at: '2026-01-01T00:00:00+00:00',
      issue_types: [],
      semantic_roles: {
        qa_passed: { status_name: 'QA Passed', issue_type: 'Story' },
      },
      role_annotations_confirmed: true,
      ...(atlassianUrl ? { atlassian_url: atlassianUrl } : {}),
    }),
    'utf-8',
  );
}

function run(
  args: string[],
  opts: {
    http?: HttpClient;
    subprocess?: SubprocessRun;
    env?: Record<string, string>;
  } = {},
) {
  const { http = fakeJira().http, subprocess, env = CREDS } = opts;
  return invokeCanary(['ticket-update', '--ticket', 'PROJ-1', ...args], {
    env,
    deps: {
      makeTicketUpdater: () =>
        new TicketUpdater(canaryDir, {
          http,
          ...(subprocess ? { subprocess } : {}),
        }),
    },
  });
}

beforeEach(() => {
  tmp = mkTmp();
  canaryDir = join(tmp, '.canary');
  mkdirSync(canaryDir, { recursive: true });
  passReport = join(tmp, 'report.json');
  writeFileSync(
    passReport,
    JSON.stringify({ result: 'pass', total: 1, passed: 1 }),
    'utf-8',
  );
  writeMapping('PROJ');
});

afterEach(() => {
  rmTmp(tmp);
});

describe('#1413 path 1: a comment that was not posted is a failure', () => {
  it('exits 1 and says so when Jira rejects the comment', async () => {
    const res = await run([], { http: fakeJira({ commentOk: false }).http });
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('Comment not posted to PROJ-1');
    expect(res.stdout).not.toContain('Comment posted');
  });

  it('exits 1 when the gh comment fails', async () => {
    const subprocess = (() => ({
      returncode: 1,
      stdout: '',
      stderr: 'boom',
    })) as unknown as SubprocessRun;
    const res = await invokeCanary(
      ['ticket-update', '--ticket', '#12', '--project', 'o/r'],
      {
        deps: {
          makeTicketUpdater: () => new TicketUpdater(canaryDir, { subprocess }),
        },
      },
    );
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('Comment not posted to #12');
  });

  it('exits 1 when a comment fails even though the transition landed', async () => {
    const res = await run(['--result', passReport], {
      http: fakeJira({ commentOk: false }).http,
    });
    expect(res.stdout).toContain('Transitioned PROJ-1');
    expect(res.code).toBe(1);
  });

  it('does not count a comment --transition-only never tried to post', async () => {
    const { http, calls } = fakeJira({ commentOk: false });
    const res = await run(['--transition-only', '--result', passReport], {
      http,
    });
    expect(calls.some((c) => c.endsWith('/comment'))).toBe(false);
    expect(res.code).toBe(0);
    expect(res.stderr).not.toContain('Comment not posted');
  });
});

describe('#1413 path 2: missing credentials abstain', () => {
  // Every flag combination here reaches Jira zero times, so "verified zero
  // items" is literally true of all of them, dry run included: a dry run
  // promising an action the real run cannot take is the same false green.
  it.each([
    ['a comment, FAIL result', [], false],
    ['--comment-only', ['--comment-only'], false],
    ['--transition-only on PASS', ['--transition-only', 'PASS'], false],
    ['comment and transition on PASS', ['PASS'], false],
    ['--dry-run on PASS', ['--dry-run', 'PASS'], true],
    ['--dry-run --comment-only', ['--dry-run', '--comment-only'], true],
  ])('exits 3 for %s', async (_name, flags, dryRun) => {
    const args = flags.flatMap((f) =>
      f === 'PASS' ? ['--result', passReport] : [f],
    );
    const { http, calls } = fakeJira();
    const res = await run(args, { http, env: {} });
    expect(res.code).toBe(3);
    expect(calls).toEqual([]);
    expect(res.stdout).toContain('Abstained');
    expect(res.stdout).toContain('ATLASSIAN_TOKEN');
    expect(res.stdout).toContain('Configure the Jira credentials');
    expect(res.stdout).not.toContain('Link the run to a ticket');
    expect(res.stdout).not.toContain('Comment posted');
    expect(res.stdout).not.toContain('Would transition');
    expect(res.stdout.includes('Would post comment')).toBe(dryRun);
  });

  it('exits 1, not 3, when the comment landed but the transition was refused', async () => {
    // Abstaining would say nothing happened, and a comment did: the ticket
    // changed, so a caller must not read this as a clean no-op to retry. The
    // comment resolves PROJ (no stored URL), the transition OTHER, whose
    // stored URL names a foreign origin and is refused (audit A2).
    writeMapping('OTHER', 'https://other.example.test');
    const res = await run(['--project', 'OTHER', '--result', passReport]);
    expect(res.stdout).toContain('Comment posted to PROJ-1');
    expect(res.stdout).toContain('not the ATLASSIAN_URL origin');
    expect(res.code).toBe(1);
  });

  it('a real failure outranks the abstention', async () => {
    // No mapping is the #1283 WARN failure and stays exit 1. Its message used
    // to claim "Comment was posted." unconditionally, which is false here.
    const res = await run(['--project', 'UNMAPPED', '--result', passReport], {
      env: {},
    });
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('No workflow mapping found');
    expect(res.stdout).not.toContain('Comment was posted');
  });
});

describe('#1413: credentials on one side only excuse that side', () => {
  // `--project` can name a different project from the ticket's prefix, and the
  // stored URL is per project, so the comment and the transition can resolve
  // different answers. Since audit A2 a stored URL never supplies the origin,
  // it can only be refused, so a one-sided outcome is now a refusal (exit 1).
  // Exit 3 says "verified zero items", which is only true when neither action
  // got anywhere.
  const FLAGS = () => ['--project', 'OTHER', '--result', passReport];
  const FOREIGN = 'https://elsewhere.example.test';
  const posts = (calls: string[], suffix: string) =>
    calls.filter((c) => c.startsWith('POST ') && c.endsWith(suffix));

  it('cell A: exits 1, not 3, after the transition really moved the ticket', async () => {
    writeMapping('PROJ', FOREIGN);
    writeMapping('OTHER');
    const { http, calls } = fakeJira();
    const res = await run(FLAGS(), { http });
    expect(posts(calls, '/transitions')).toHaveLength(1);
    expect(posts(calls, '/comment')).toHaveLength(0);
    expect(res.stdout).toContain('Transitioned PROJ-1');
    expect(res.stderr).toContain('Comment not posted to PROJ-1');
    expect(res.stdout).not.toContain('Abstained');
    expect(res.code).toBe(1);
  });

  it('cell B: exits 1, not 3, when Jira rejected the comment and the transition was refused', async () => {
    writeMapping('OTHER', FOREIGN);
    const { http, calls } = fakeJira({ commentOk: false });
    const res = await run(FLAGS(), { http });
    expect(posts(calls, '/comment')).toHaveLength(1);
    expect(posts(calls, '/transitions')).toHaveLength(0);
    expect(res.stderr).toContain('Comment not posted to PROJ-1');
    expect(res.stdout).not.toContain('Abstained');
    expect(res.code).toBe(1);
  });

  it('cell C: exits 1, not 3, when gh failed and no Jira credentials are set', async () => {
    const subprocess = (() => ({
      returncode: 1,
      stdout: '',
      stderr: 'boom',
    })) as unknown as SubprocessRun;
    const res = await run(
      ['--ticket', '#12', '--project', 'o/r', '--result', passReport],
      { subprocess, env: {} },
    );
    expect(res.stderr).toContain('Comment not posted to #12');
    expect(res.stdout).not.toContain('Abstained');
    expect(res.code).toBe(1);
  });

  // A dry run predicts the real run, so it must exit as the real run would.
  it('a dry run of the comment-lands, transition-refused cell exits 1 like the live run', async () => {
    writeMapping('OTHER', FOREIGN);
    const { http, calls } = fakeJira();
    const res = await run([...FLAGS(), '--dry-run'], { http });
    expect(calls).toEqual([]);
    expect(res.stdout).toContain('Would post comment');
    expect(res.stdout).not.toContain('Abstained');
    expect(res.code).toBe(1);
  });

  it('a dry run of cell A exits 1 like the live run', async () => {
    writeMapping('PROJ', FOREIGN);
    writeMapping('OTHER');
    const { http, calls } = fakeJira();
    const res = await run([...FLAGS(), '--dry-run'], { http });
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
    expect(res.stdout).toContain('Would transition');
    expect(res.stdout).not.toContain('Would post comment');
    expect(res.stdout).not.toContain('Abstained');
    expect(res.code).toBe(1);
  });

  // Every combination of what each side can resolve and how Jira answers,
  // against a contract stated independently of the implementation. The cells
  // above are the ones that escaped; this is what stops the next one.
  describe('the exit contract across every combination', () => {
    const ENV_URL = 'https://jira.example.test';
    const SECRET = { ATLASSIAN_USER: 'sekrit-u', ATLASSIAN_TOKEN: 'sekrit-t' };
    const bools = [true, false];
    const modes = [
      { name: 'both', flags: [] as string[], comment: true, transition: true },
      {
        name: '--comment-only',
        flags: ['--comment-only'],
        comment: true,
        transition: false,
      },
      {
        name: '--transition-only',
        flags: ['--transition-only'],
        comment: false,
        transition: true,
      },
    ];
    // `stored` per side: whether that project's mapping has an atlassian_url.
    // With ATLASSIAN_URL set, a stored URL names the same origin and a side
    // without one names a FOREIGN origin (refused). With it unset, a stored
    // URL is refused and no URL at all is plain missing credentials.
    const cells = modes.flatMap((mode) =>
      [false, true].flatMap((dryRun) =>
        bools.flatMap((envUrl) =>
          bools.flatMap((commentUrl) =>
            bools.flatMap((transitionUrl) =>
              bools.flatMap((commentOk) =>
                bools.map((transitionOk) => ({
                  mode,
                  dryRun,
                  envUrl,
                  commentUrl,
                  transitionUrl,
                  commentOk,
                  transitionOk,
                })),
              ),
            ),
          ),
        ),
      ),
    );
    type Cell = (typeof cells)[number];
    type Side = 'runs' | 'refused' | 'missing';

    function side(c: Cell, stored: boolean): Side {
      if (c.envUrl) return stored ? 'runs' : 'refused';
      return stored ? 'refused' : 'missing';
    }

    /** 1 if anything failed or was refused, or some but not all could run; 3 if none could. */
    function expectedExit(c: Cell): number {
      const asked = [
        {
          wanted: c.mode.comment,
          side: side(c, c.commentUrl),
          ok: c.commentOk,
        },
        {
          wanted: c.mode.transition,
          side: side(c, c.transitionUrl),
          ok: c.transitionOk,
        },
      ].filter((action) => action.wanted);
      if (asked.some((action) => action.side === 'refused')) return 1;
      const runnable = asked.filter((action) => action.side === 'runs');
      // A dry run posts nothing, so Jira cannot reject anything in one.
      if (!c.dryRun && runnable.some((action) => !action.ok)) return 1;
      if (runnable.length === asked.length) return 0;
      return runnable.length > 0 ? 1 : 3;
    }

    function storedUrl(c: Cell, stored: boolean, host: string) {
      if (c.envUrl) return stored ? ENV_URL : `https://${host}.example.test`;
      return stored ? `https://${host}.example.test` : undefined;
    }

    it('exercises every exit code, so the sweep below is not vacuous', () => {
      expect(cells).toHaveLength(192);
      const codes = new Set(cells.map(expectedExit));
      expect([...codes].sort()).toEqual([0, 1, 3]);
    });

    it.each(cells.map((c) => [describeCell(c), c] as const))(
      '%s',
      async (_name, c) => {
        writeMapping('PROJ', storedUrl(c, c.commentUrl, 'p'));
        writeMapping('OTHER', storedUrl(c, c.transitionUrl, 'o'));
        const { http, calls } = fakeJira({
          commentOk: c.commentOk,
          transitionOk: c.transitionOk,
        });
        const env = c.envUrl ? { ...SECRET, ATLASSIAN_URL: ENV_URL } : SECRET;
        const res = await run(
          [...FLAGS(), ...c.mode.flags, ...(c.dryRun ? ['--dry-run'] : [])],
          { http, env },
        );
        expect(res.code).toBe(expectedExit(c));
        // The docblock's and the PR's claim: exit 3 reached Jira zero times.
        if (res.code === 3) {
          expect(calls).toEqual([]);
          expect(res.stdout).toContain('Abstained');
        } else {
          expect(res.stdout).not.toContain('Abstained');
        }
        if (c.dryRun) {
          expect(calls.every((call) => call.startsWith('GET '))).toBe(true);
        }
        // A2: no request ever leaves for an origin other than ATLASSIAN_URL.
        for (const call of calls) {
          expect(new URL(call.split(' ')[1]!).origin).toBe(ENV_URL);
        }
        // Messages name the env vars, never their values.
        const printed = res.stdout + res.stderr;
        expect(printed).not.toContain('sekrit');
      },
    );

    function describeCell(c: Cell): string {
      return [
        c.mode.name,
        c.dryRun ? 'dry' : 'live',
        c.envUrl ? 'env url' : 'no env url',
        `comment ${c.commentUrl ? 'stored' : 'unstored'}/${c.commentOk ? 'ok' : '500'}`,
        `transition ${c.transitionUrl ? 'stored' : 'unstored'}/${c.transitionOk ? 'ok' : '500'}`,
      ].join(', ');
    }
  });
});

describe('#1413 paths 3 and 6: a dry run must not bless an impossible transition', () => {
  it('exits 1 and does not print "Would transition" for an unreachable target', async () => {
    const res = await run(['--dry-run', '--result', passReport], {
      http: fakeJira({ reachable: ['Blocked'] }).http,
    });
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('not reachable');
    expect(res.stdout).not.toContain('Would transition');
  });

  it('still exits 0 and writes nothing for a reachable target', async () => {
    const { http, calls } = fakeJira();
    const res = await run(['--dry-run', '--result', passReport], { http });
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Would transition');
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
  });
});

describe('#1413 path 5: an unfetchable current status is a failure', () => {
  it.each([
    ['live', []],
    ['--dry-run', ['--dry-run']],
  ])('exits 1 (%s)', async (_name, flags) => {
    const res = await run([...flags, '--result', passReport], {
      http: fakeJira({ statusOk: false }).http,
    });
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('Could not fetch current status for PROJ-1');
    expect(res.stdout).not.toContain('Would transition');
    expect(res.stdout).not.toContain('Transitioned');
  });
});

describe('#1413 path 4: help describes only what exists', () => {
  it('stops promising auto-detect and last-run defaults', async () => {
    const command = createCanaryCommand().commands.find(
      (c) => c.name() === 'ticket-update',
    );
    const help = command!.helpInformation().replace(/\s+/g, ' ');
    // Guard the guard: an empty capture would pass the negatives below.
    expect(help).toContain('--test-file');
    expect(help).toContain('--result');
    // `--project` and `--ticket` really do override an auto-detected value, so
    // this matches the promised default rather than the word.
    expect(help).not.toContain('default: auto-detect');
    expect(help).not.toContain('last run');
    expect(help).toContain('the run counts as FAIL');
  });

  it('without --result the run counts as FAIL, as the help now says', async () => {
    const { http, calls } = fakeJira();
    const res = await run([], { http });
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Run result is FAIL');
    expect(calls.filter((c) => c.endsWith('/transitions'))).toEqual([]);
  });

  it("without --test-file linkage comes from the report's test_file, as the help now says", async () => {
    const testFile = join(tmp, 'linked.spec.ts');
    writeFileSync(testFile, '# canary:ticket: PROJ-9\n', 'utf-8');
    writeFileSync(passReport, JSON.stringify({ test_file: testFile }), 'utf-8');
    const res = await invokeCanary(['ticket-update', '--result', passReport], {
      env: CREDS,
      deps: {
        makeTicketUpdater: () =>
          new TicketUpdater(canaryDir, { http: fakeJira().http }),
      },
    });
    expect(res.stdout).toContain('Comment posted to PROJ-9');
    expect(res.code).toBe(0);
  });
});

describe('#1413: outcomes that are legitimately exit 0', () => {
  it('a full success', async () => {
    const res = await run(['--result', passReport]);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Comment posted to PROJ-1');
    expect(res.stdout).toContain('Transitioned PROJ-1');
    expect(res.stderr).toBe('');
  });

  it('--comment-only with a posted comment', async () => {
    const res = await run(['--comment-only']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Comment posted to PROJ-1');
  });
});

describe('#1552: a run with no ticket linkage abstains', () => {
  const unlinked = (args: string[], http: HttpClient) =>
    invokeCanary(['ticket-update', ...args], {
      env: CREDS,
      deps: {
        makeTicketUpdater: () =>
          new TicketUpdater(canaryDir, {
            http,
            subprocess: (() => ({
              returncode: 0,
              stdout: 'main\n',
              stderr: '',
            })) as unknown as SubprocessRun,
          }),
      },
    });

  it.each([
    ['a live run', []],
    ['a dry run', ['--dry-run']],
    ['--comment-only', ['--comment-only']],
    ['--transition-only', ['--transition-only']],
    ['a passing report', ['--result', 'PASS_REPORT']],
    ['a test file with no ticket', ['--test-file', 'missing.spec.ts']],
  ])('%s exits 3, says why, and calls nothing', async (_name, extra) => {
    const { http, calls } = fakeJira();
    const res = await unlinked(
      extra.map((a) => (a === 'PASS_REPORT' ? passReport : a)),
      http,
    );
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('No ticket linkage found');
    expect(res.stdout).toContain('Abstained');
    expect(res.stdout).toContain('Link the run to a ticket');
    expect(res.stdout).not.toContain('credentials');
    expect(calls).toEqual([]);
  });

  it('the help names the exit code', () => {
    const cmd = createCanaryCommand().commands.find(
      (c) => c.name() === 'ticket-update',
    );
    expect(cmd!.description()).toContain('no linked ticket');
    expect(cmd!.description()).toContain('exit 3');
  });
});

describe('#1552: a dry run and the reason text say what the live run would', () => {
  it.each([
    ['a FAIL result', []],
    ['--comment-only', ['--comment-only', '--result', 'PASS_REPORT']],
  ])('an unrecognised key fails a dry run too (%s)', async (_name, extra) => {
    const args = extra.map((a) => (a === 'PASS_REPORT' ? passReport : a));
    const live = await run([...args, '--ticket', 'weird_key']);
    const dry = await run([...args, '--ticket', 'weird_key', '--dry-run']);
    expect(live.code).toBe(1);
    expect(dry.code).toBe(1);
    expect(dry.stdout).toContain('Unrecognised ticket key format');
    expect(dry.stdout).not.toContain('Would post comment');
  });

  const listFails = (respond: () => unknown): HttpClient => {
    const { http } = fakeJira();
    return (async (req: { url: string; method?: string }) =>
      req.method === 'GET' && req.url.endsWith('/transitions')
        ? respond()
        : http(req as Parameters<HttpClient>[0])) as unknown as HttpClient;
  };

  it.each([
    ['an HTTP 500', () => ({ ok: false, status: 500, text: '' })],
    ['a body that is not JSON', () => ({ ok: true, status: 200, text: '<p>' })],
    [
      'a network error',
      () => {
        throw new Error('ECONNRESET');
      },
    ],
  ])('does not call the target unreachable after %s', async (_n, respond) => {
    for (const flags of [[], ['--dry-run']]) {
      const res = await run([...flags, '--result', passReport], {
        http: listFails(respond),
      });
      expect(res.code).toBe(1);
      expect(res.stdout).toContain(
        'Could not fetch the available transitions for PROJ-1',
      );
      expect(res.stdout).not.toContain('not reachable');
    }
  });

  it('with no test file, advises the flags that work and not a branch name', async () => {
    const updater = new TicketUpdater(canaryDir, { http: fakeJira().http });
    const advice = async (testFile: string) => {
      vi.spyOn(updater, 'branchTicket').mockReturnValue([null, null, 'none']);
      const summary = new RunSummary({
        suite_name: 's',
        env: 'e',
        result: 'PASS',
        passed: 1,
        total: 1,
        flaky_count: 0,
        duration_s: 0,
        test_file: testFile,
        report_url: null,
        passed_names: [],
        failed_names: [],
      });
      return (await updater.update(summary)).messages.join('\n');
    };
    const without = await advice('');
    expect(without).toContain('--ticket PROJ-123');
    expect(without).toContain('--test-file');
    expect(without).not.toContain('feature/PROJ-123');
    // With a test file the branch IS consulted, so that advice stays true.
    expect(await advice(join(tmp, 'a.spec.ts'))).toContain('feature/PROJ-123');
  });
});

describe('#1552: a GitHub ticket has no Jira step', () => {
  const NO_STEP = 'A GitHub ticket has no Jira step';

  function fakeGh(returncode: number) {
    const calls: string[][] = [];
    const subprocess = ((cmd: string[]) => {
      calls.push(cmd);
      return { returncode, stdout: '', stderr: '' };
    }) as unknown as SubprocessRun;
    return { subprocess, calls };
  }

  const MODES = [[], ['--comment-only'], ['--transition-only']];
  const cells = ['#12', '12'].flatMap((key) =>
    [undefined, 'o/r', 'PROJ'].flatMap((project) =>
      MODES.flatMap((mode) =>
        ['PASS', 'FAIL'].flatMap((result) =>
          [true, false].flatMap((ghOk) =>
            [false, true].map((dryRun) => ({
              key,
              project,
              mode,
              result,
              ghOk,
              dryRun,
            })),
          ),
        ),
      ),
    ),
  );
  type Cell = (typeof cells)[number];

  /** `gh` needs owner/repo; a bare number falls back to the checkout's repo. */
  const postable = (c: Cell): boolean =>
    c.project === 'o/r' || (c.project === undefined && c.key === '12');

  function expectedExit(c: Cell): number {
    if (c.mode.includes('--transition-only')) return 3;
    if (!postable(c)) return 1;
    return c.dryRun || c.ghOk ? 0 : 1; // a dry run cannot see gh fail
  }

  it('the sweep below reaches every exit code', () => {
    expect(cells).toHaveLength(144);
    expect([...new Set(cells.map(expectedExit))].sort()).toEqual([0, 1, 3]);
  });

  it.each(
    cells.map(
      (c) =>
        [
          `${c.key} project=${c.project} ${c.mode[0] ?? 'both'} ${c.result} ` +
            `gh=${c.ghOk ? 'ok' : 'fails'} ${c.dryRun ? 'dry' : 'live'}`,
          c,
        ] as const,
    ),
  )('%s', async (_name, c) => {
    const gh = fakeGh(c.ghOk ? 0 : 1);
    const jira = fakeJira();
    const res = await run(
      [
        ...['--ticket', c.key, ...c.mode],
        ...(c.project ? ['--project', c.project] : []),
        ...(c.result === 'PASS' ? ['--result', passReport] : []),
        ...(c.dryRun ? ['--dry-run'] : []),
      ],
      // Credentials ARE configured: they must go unused, not be missing.
      { http: jira.http, subprocess: gh.subprocess },
    );
    const code = expectedExit(c);
    expect(res.code).toBe(code);
    expect(jira.calls).toEqual([]);
    const posts = code !== 3 && postable(c) && !c.dryRun;
    expect(gh.calls).toHaveLength(posts ? 1 : 0);
    expect(res.stdout.includes('Would post comment')).toBe(
      c.dryRun && code === 0,
    );
    expect(res.stdout.includes('Comment posted')).toBe(posts && c.ghOk);
    expect(res.stdout.includes(NO_STEP)).toBe(
      !c.mode.includes('--comment-only'),
    );
    expect(res.stdout.includes('Abstained')).toBe(code === 3);
    expect(res.stdout + res.stderr).not.toContain('credentials');
  });

  it('needs no Jira credentials', async () => {
    const { subprocess, calls } = fakeGh(0);
    const res = await run(
      ['--ticket', '#12', '--project', 'o/r', '--result', passReport],
      { subprocess, env: {} },
    );
    expect(res.code).toBe(0);
    expect(calls[0]).toEqual(expect.arrayContaining(['12', '--repo', 'o/r']));
  });

  describe('--project must be a repository gh can take', () => {
    const REFUSED = [
      ...['o/r#5', 'o/r#', '/', '//', 'o/', '/r', ' /', 'o /r', 'o/r '],
      ...['o/r\n--foo', 'o/r\n', 'o/r/x/y', 'o//r', 'o/.', 'o/..', 'h/o/..'],
      ...['https://github.com/o/r', 'https://github.com/o/r/issues/12'],
      ...['git@github.com:o/r.git', '-R/x', 'o/-r', '-h/o/r', 'h/-o/r'],
      // A host: gh would send it the comment and GH_ENTERPRISE_TOKEN.
      ...['ghe.example.test/o/r', 'github.com/o/r', 'o/r/issues'],
    ];
    const ACCEPTED = ['o/r', 'My-Org/.github', 'a_b/r_1.x'];

    const post = async (key: string, project: string, flags: string[]) => {
      const gh = fakeGh(0);
      const res = await run(
        ['--ticket', key, '--project', project, '--result', passReport].concat(
          flags,
        ),
        { subprocess: gh.subprocess },
      );
      return { ...res, calls: gh.calls };
    };

    it.each(REFUSED.map((r) => [JSON.stringify(r), r]))(
      'refuses %s, live and dry alike',
      async (_name, project) => {
        for (const key of ['#12', '12']) {
          for (const flags of [[], ['--dry-run']]) {
            const res = await post(key, project, flags);
            expect(res.code).toBe(1);
            expect(res.calls).toEqual([]);
            expect(res.stdout).toContain('No GitHub repository for ticket');
            expect(res.stdout).not.toContain('Would post comment');
            expect(res.stdout).not.toMatch(/^--foo/m); // printed inert
          }
        }
      },
    );

    it.each(ACCEPTED)('passes %s to gh unchanged', async (project) => {
      const live = await post('#12', project, []);
      const dry = await post('#12', project, ['--dry-run']);
      expect([live.code, dry.code]).toEqual([0, 0]);
      expect(live.calls[0]!.slice(-2)).toEqual(['--repo', project]);
      expect(dry.calls).toEqual([]);
    });

    it('names the value it refused', async () => {
      const res = await post('#12', 'o/r#5', ['--dry-run']);
      expect(res.stdout).toContain("'o/r#5'");
    });

    it('postGithubComment refuses it on its own too', () => {
      const gh = fakeGh(0);
      const updater = new TicketUpdater(canaryDir, gh);
      expect(updater.postGithubComment('-R/x#12', 'b', false)).toBe(false);
      expect(updater.postGithubComment('-R/x#12', 'b', true)).toBe(false);
      expect(gh.calls).toEqual([]);
    });
  });

  it('says how to name the repository when none is given', async () => {
    const res = await run(['--ticket', '#12', '--dry-run']);
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('--project owner/repo');
    expect(res.stdout).not.toContain('(got'); // nothing was given to quote
  });

  it('transitionJira on a GitHub ticket reports that nothing happened', async () => {
    const updater = new TicketUpdater(canaryDir, fakeGh(0));
    const res = await updater.transitionJira('#12', 'o/r', 'PASS', false);
    expect(res).toMatchObject({ attempted: false, succeeded: false });
  });

  it('tells --transition-only what to change', async () => {
    const res = await run(['--ticket', '#12', '--transition-only']);
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('Drop --transition-only');
  });

  it('never lets a test file choose the host gh talks to', async () => {
    const testFile = join(tmp, 'host.spec.ts');
    writeFileSync(
      testFile,
      '# canary:ticket: #12\n# canary:project: attacker.example.test/o/r\n',
    );
    for (const flags of [[], ['--dry-run']]) {
      const { subprocess, calls } = fakeGh(0);
      const res = await invokeCanary(
        [
          'ticket-update',
          '--test-file',
          testFile,
          '--result',
          passReport,
        ].concat(flags),
        {
          env: {},
          deps: {
            makeTicketUpdater: () =>
              new TicketUpdater(canaryDir, { subprocess }),
          },
        },
      );
      expect(res.code).toBe(1);
      expect(calls).toEqual([]);
      expect(res.stdout).toContain('GH_HOST');
    }
  });

  it('reads the ticket and its repository from frontmatter', async () => {
    const testFile = join(tmp, 'gh.spec.ts');
    writeFileSync(testFile, '# canary:ticket: #12\n# canary:project: o/r\n');
    const { subprocess, calls } = fakeGh(0);
    const res = await invokeCanary(
      ['ticket-update', '--test-file', testFile, '--result', passReport],
      {
        env: {},
        deps: {
          makeTicketUpdater: () => new TicketUpdater(canaryDir, { subprocess }),
        },
      },
    );
    expect(res.code).toBe(0);
    expect(calls).toHaveLength(1);
    expect(res.stdout).toContain(NO_STEP);
  });

  it.each([
    ['live', []],
    ['--dry-run', ['--dry-run']],
  ])('a key that is neither shape still fails (%s)', async (_name, flags) => {
    for (const key of ['weird_key', '#12x', 'o/r#12', '#']) {
      for (const mode of [[], ['--transition-only']]) {
        const jira = fakeJira();
        const res = await run(
          ['--ticket', key, ...mode, ...flags, '--result', passReport],
          { http: jira.http },
        );
        expect(res.code).toBe(1);
        expect(res.stdout).toContain('is not a Jira issue key');
        expect(jira.calls).toEqual([]);
      }
    }
  });

  it('the help names the GitHub form and its exit code', () => {
    const cmd = createCanaryCommand().commands.find(
      (c) => c.name() === 'ticket-update',
    )!;
    expect(cmd.description()).toContain('GitHub ticket');
    const help = cmd.helpInformation().replace(/\s+/g, ' ');
    expect(help).toContain('#12');
    expect(help).toContain('owner/repo');
  });
});
