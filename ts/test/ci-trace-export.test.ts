/**
 * Contract tests for `scripts/ci-trace-export.mjs`, which sends one finished
 * GitHub Actions run to Honeycomb as a trace: the run, its jobs, their steps.
 *
 * Two things matter most here. The payload must hold only the fields we chose
 * (GitHub's run object also carries commit messages, names and emails), and a
 * run that was not delivered must never exit 0.
 *
 * No test reaches the network. The API and `fetch` are injected, and the CLI
 * runs with a stub `gh` on PATH.
 */

import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'ci-trace-export.mjs');
const WORKFLOWS = join(REPO_ROOT, '.github', 'workflows');

const { exportRun, readRun, sendTrace } = await import(
  pathToFileURL(SCRIPT).href
);
const { buildTrace } = await import(
  pathToFileURL(join(REPO_ROOT, 'scripts', 'lib', 'ci-trace.mjs')).href
);

const REPO = 'acme/shop';

const run = (over = {}) => ({
  id: 42,
  name: 'Harness Checks',
  event: 'pull_request',
  status: 'completed',
  conclusion: 'failure',
  run_attempt: 2,
  run_started_at: '2026-12-31T10:00:00Z',
  created_at: '2026-12-31T09:00:00Z',
  updated_at: '2026-12-31T10:30:00Z',
  head_branch: 'feat/cart',
  head_sha: 'a'.repeat(40),
  html_url: 'https://github.com/acme/shop/actions/runs/42',
  path: '.github/workflows/harness.yml',
  display_title: 'secret title',
  actor: { login: 'secret-login' },
  triggering_actor: { login: 'secret-login' },
  head_commit: {
    message: 'secret message',
    author: { name: 'Secret Name', email: 'secret@example.test' },
  },
  ...over,
});

const step = (number: number, over = {}) => ({
  name: `step ${number}`,
  number,
  status: 'completed',
  conclusion: 'success',
  started_at: '2026-12-31T10:00:10Z',
  completed_at: '2026-12-31T10:01:00Z',
  ...over,
});

const job = (id: number, over = {}) => ({
  id,
  name: `job ${id}`,
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-12-31T10:00:02Z',
  started_at: '2026-12-31T10:00:07Z',
  completed_at: '2026-12-31T10:05:00Z',
  html_url: `https://github.com/acme/shop/actions/runs/42/job/${id}`,
  labels: ['ubuntu-latest'],
  runner_name: 'secret-runner',
  steps: [step(1), step(2)],
  ...over,
});

interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  status?: { code: number };
  attributes: {
    key: string;
    value: { stringValue?: string; intValue?: string };
  }[];
}

const spansOf = (payload: {
  resourceSpans: { scopeSpans: { spans: Span[] }[] }[];
}): Span[] => payload.resourceSpans[0]!.scopeSpans[0]!.spans;

const attrs = (span: Span) =>
  Object.fromEntries(
    span.attributes.map((a) => [
      a.key,
      a.value.stringValue ?? Number(a.value.intValue),
    ]),
  );

const trace = (r: object = run(), jobs: unknown[] = [job(7)]) =>
  buildTrace({ repo: REPO, run: r, jobs });

const nanos = (iso: string) => `${Date.parse(iso)}000000`;

describe('buildTrace', () => {
  it('nests steps under jobs under the run, in one trace', () => {
    const spans = spansOf(trace(run(), [job(7), job(8)]).payload);
    const byName = (name: string) => spans.filter((s) => s.name === name);
    const [root] = byName('Harness Checks');
    const jobs = [byName('job 7')[0]!, byName('job 8')[0]!];

    expect(spans).toHaveLength(7);
    expect(root!.parentSpanId).toBeUndefined();
    expect(jobs.map((s) => s.parentSpanId)).toEqual([
      root!.spanId,
      root!.spanId,
    ]);
    for (const name of ['step 1', 'step 2']) {
      expect(byName(name).map((s) => s.parentSpanId)).toEqual(
        jobs.map((s) => s.spanId),
      );
    }
    expect(new Set(spans.map((s) => s.traceId)).size).toBe(1);
    expect(new Set(spans.map((s) => s.spanId)).size).toBe(7);
    for (const s of spans) {
      expect(s.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(s.spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(Number.isInteger(s.kind)).toBe(true);
    }
  });

  it('gives a re-run attempt its own trace, and the same attempt the same one', () => {
    const id = (r: object) => spansOf(trace(r).payload)[0]!.traceId;
    expect(id(run())).toBe(id(run()));
    expect(id(run())).not.toBe(id(run({ run_attempt: 3 })));
  });

  it('ends the run at its last job, not at updated_at', () => {
    const jobs = [job(7), job(8, { completed_at: '2026-12-31T10:09:00Z' })];
    const [root] = spansOf(trace(run(), jobs).payload);
    expect(root!.startTimeUnixNano).toBe(nanos('2026-12-31T10:00:00Z'));
    expect(root!.endTimeUnixNano).toBe(nanos('2026-12-31T10:09:00Z'));
  });

  it('records names, results, branch, SHA and queue time', () => {
    const { payload } = trace();
    const [root, first, s1] = spansOf(payload);

    expect(payload.resourceSpans[0].resource.attributes).toContainEqual({
      key: 'service.name',
      value: { stringValue: 'canary-ci' },
    });
    expect(root!.name).toBe('Harness Checks');
    expect(attrs(root!)).toMatchObject({
      'ci.span': 'run',
      'cicd.pipeline.name': 'Harness Checks',
      'cicd.pipeline.run.id': '42',
      'cicd.pipeline.result': 'failure',
      'ci.event': 'pull_request',
      'ci.attempt': 2,
      'ci.jobs': 1,
      'vcs.ref.head.name': 'feat/cart',
      'vcs.ref.head.revision': 'a'.repeat(40),
    });
    expect(attrs(first!)).toMatchObject({
      'ci.span': 'job',
      'cicd.pipeline.name': 'Harness Checks',
      'cicd.pipeline.task.name': 'job 7',
      'cicd.pipeline.task.run.result': 'success',
      'ci.queue_ms': 5000,
      'ci.runner': 'ubuntu-latest',
      'ci.event': 'pull_request',
    });
    expect(attrs(s1!)).toMatchObject({
      'ci.span': 'step',
      'ci.job': 'job 7',
      'ci.step.number': 1,
      'cicd.pipeline.task.name': 'step 1',
    });
  });

  it('marks failures as errors, and leaves cancelled and skipped alone', () => {
    const jobs = ['failure', 'timed_out', 'cancelled', 'skipped'].map(
      (conclusion, i) => job(i + 1, { conclusion, steps: [] }),
    );
    const [root, ...rest] = spansOf(trace(run(), jobs).payload);
    expect(root!.status).toEqual({ code: 2 });
    expect(rest.map((s) => s.status?.code)).toEqual([
      2,
      2,
      undefined,
      undefined,
    ]);
  });

  it('counts jobs and steps with no times instead of inventing them', () => {
    const { payload, untimed } = trace(run(), [
      job(1, { started_at: null, completed_at: null, steps: [] }),
      job(2, { steps: [step(1, { completed_at: null }), step(2)] }),
    ]);
    expect(spansOf(payload).map((s) => s.name)).toEqual([
      'Harness Checks',
      'job 2',
      'step 2',
    ]);
    expect(untimed).toBe(2);
  });

  it('leaves out jobs a partial re-run carried over from an earlier attempt', () => {
    // "Re-run failed jobs" lists the passed jobs again: new id, new created_at,
    // old times. Sending them would count them twice.
    const old = job(1, {
      created_at: '2026-12-31T10:00:02Z',
      started_at: '2026-12-31T09:00:07Z',
      completed_at: '2026-12-31T09:05:00Z',
    });
    const { payload, carried } = trace(run(), [old, job(2)]);
    const spans = spansOf(payload);
    expect(spans.map((s) => s.name)).toEqual([
      'Harness Checks',
      'job 2',
      'step 1',
      'step 2',
    ]);
    expect(attrs(spans[0]!)['ci.jobs']).toBe(1);
    expect(carried).toBe(1);
  });

  it('keeps a skipped job, whose end can be just before its creation', () => {
    const skipped = job(1, {
      conclusion: 'skipped',
      created_at: '2026-12-31T10:00:09Z',
      started_at: '2026-12-31T10:00:09Z',
      completed_at: '2026-12-31T10:00:02Z',
      steps: [],
    });
    const { payload, carried } = trace(run(), [skipped]);
    expect(spansOf(payload)).toHaveLength(2);
    expect(carried).toBe(0);
  });

  it('never ends a span before it starts', () => {
    const odd = job(1, {
      created_at: '2026-12-31T10:00:09Z',
      completed_at: '2026-12-31T10:00:06Z',
      steps: [],
    });
    const spans = spansOf(trace(run(), [odd]).payload);
    for (const s of spans) {
      expect(
        BigInt(s.endTimeUnixNano) >= BigInt(s.startTimeUnixNano),
        s.name,
      ).toBe(true);
    }
    expect(attrs(spans[1]!)['ci.queue_ms']).toBe(0);
  });

  it('sends no message, title, name, login, email or runner name', () => {
    expect(JSON.stringify(trace().payload)).not.toMatch(/secret/i);
  });
});

describe('readRun', () => {
  const fakeApi = (r: object, pages: unknown[][], total: number) => {
    const calls: string[] = [];
    const api = (path: string) => {
      calls.push(path);
      const page = /[?&]page=(\d+)/.exec(path);
      return page
        ? { total_count: total, jobs: pages[Number(page[1]) - 1] ?? [] }
        : r;
    };
    return { calls, api };
  };
  const read = (api: unknown) =>
    readRun({ repo: REPO, runId: '42', attempt: '2', api });

  it('reads the attempt it was asked for, across every page of jobs', () => {
    const { calls, api } = fakeApi(run(), [[job(1)], [job(2)]], 2);
    expect(read(api).jobs.map((j: { id: number }) => j.id)).toEqual([1, 2]);
    expect(calls[0]).toBe('repos/acme/shop/actions/runs/42/attempts/2');
    expect(calls[1]).toContain('/runs/42/attempts/2/jobs?');
  });

  it('refuses a short job list rather than sending part of a run', () => {
    const { api } = fakeApi(run(), [[job(1)]], 3);
    expect(() => read(api)).toThrow(/1 of 3 jobs/);
  });

  it('refuses a run that has not finished', () => {
    const { api } = fakeApi(run({ status: 'in_progress' }), [[job(1)]], 1);
    expect(() => read(api)).toThrow(/in_progress/);
  });
});

const KEY = 'not-a-real-key';
const reply = (status: number, body: string) => async () =>
  new Response(body, { status });

describe('sendTrace', () => {
  it('posts JSON to the US endpoint with the key in its header', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    await sendTrace({
      payload: { a: 1 },
      key: KEY,
      fetchImpl: async (url: string, init: RequestInit) => {
        seen.push({ url, init });
        return new Response('{}', { status: 200 });
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://api.honeycomb.io/v1/traces');
    expect(seen[0]!.init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-honeycomb-team': KEY },
      body: '{"a":1}',
    });
    expect(seen[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['a refusal', reply(401, 'unknown API key'), /401.*unknown API key/],
    [
      'rejected spans',
      reply(200, '{"partialSuccess":{"rejectedSpans":"3"}}'),
      /rejected 3 span/,
    ],
    ['an unreadable answer', reply(200, '<html>'), /not JSON/],
    [
      'a network error that repeats the key',
      async () => {
        throw new Error(`bad header ${KEY}`);
      },
      /bad header \[key\]/,
    ],
    ['a refusal that repeats the key', reply(400, `no ${KEY}`), /no \[key\]/],
    [
      'a refusal with the key across the cut-off point',
      reply(400, `${'x'.repeat(295)}${KEY}`),
      /x\[key\]?$/,
    ],
    [
      'a network error, naming its cause',
      async () => {
        throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
      },
      /fetch failed \(ENOTFOUND\)/,
    ],
  ])('fails on %s', async (_name, fetchImpl, message) => {
    await expect(
      sendTrace({ payload: {}, key: KEY, fetchImpl }),
    ).rejects.toThrow(message);
  });

  it('accepts an empty 200 body', async () => {
    await expect(
      sendTrace({ payload: {}, key: KEY, fetchImpl: reply(200, '') }),
    ).resolves.toBeUndefined();
  });
});

describe('exportRun exit codes', () => {
  const apiWith =
    (jobs: unknown[], over = {}) =>
    (path: string) =>
      path.includes('/jobs?') ? { total_count: jobs.length, jobs } : run(over);
  const timeless = job(7, { started_at: null, completed_at: null });
  const call = (over: Record<string, unknown>) =>
    exportRun({
      repo: REPO,
      runId: '42',
      attempt: '2',
      key: KEY,
      api: apiWith([job(7)]),
      fetchImpl: reply(200, '{}'),
      ...over,
    });

  it('is 0 when the spans were accepted, and trims the key', async () => {
    let sentKey: unknown;
    const got = await call({
      key: `${KEY}\n`,
      fetchImpl: async (_url: string, init: RequestInit) => {
        sentKey = (init.headers as Record<string, string>)['x-honeycomb-team'];
        return new Response('{}');
      },
    });
    expect(got.code).toBe(0);
    expect(got.message).toMatch(/sent 4 spans/);
    expect(sentKey).toBe(KEY);
  });

  it('is 1 when Honeycomb refuses', async () => {
    const got = await call({ fetchImpl: reply(500, 'down') });
    expect(got.code).toBe(1);
    expect(got.message).toMatch(/500/);
  });

  const ghDown = () => {
    throw new Error('gh down');
  };
  it.each([
    ['no key', { key: ' ' }, /HONEYCOMB_API_KEY/],
    ['GitHub unreachable', { api: ghDown }, /gh down/],
    ['no jobs', { api: apiWith([]) }, /no jobs/],
    ['no job times', { api: apiWith([timeless]) }, /no job .* times/],
    [
      'no run start time',
      { api: apiWith([job(7)], { run_started_at: null }) },
      /no start time/,
    ],
  ])('abstains (3) with %s, and sends nothing', async (_n, over, message) => {
    let sent = 0;
    const got = await call({
      fetchImpl: async () => {
        sent += 1;
        return new Response('{}');
      },
      ...over,
    });
    expect(got.code).toBe(3);
    expect(got.message).toMatch(message);
    expect(sent).toBe(0);
  });
});

describe('the command', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const cli = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    runCapture(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, HONEYCOMB_API_KEY: '', ...env },
    });

  it.each([
    [[]],
    [['--repo', 'nope', '42']],
    [['--repo', REPO, 'abc']],
    [['--repo', REPO, '--attempt', '0', '42']],
  ])('exits 2 on bad usage: %j', (args) => {
    expect(cli(args).status).toBe(2);
  });

  /** Puts a stub `gh` running `body` first on PATH. */
  const withGh = (body: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-trace-'));
    dirs.push(dir);
    const stub = join(dir, 'gh');
    writeFileSync(stub, `#!${process.execPath}\n${body}\n`);
    chmodSync(stub, 0o755);
    return { PATH: `${dir}${delimiter}${process.env.PATH}` };
  };
  const goodGh = () => {
    const jobs = JSON.stringify({ total_count: 1, jobs: [job(7)] });
    return withGh(
      `console.log(JSON.stringify(process.argv[3].includes('/jobs?') ? ${jobs} : ${JSON.stringify(run())}));`,
    );
  };

  it('--dry-run prints the payload and needs no key', () => {
    const got = cli(['--repo', REPO, '--dry-run', '42'], goodGh());
    expect(got.status, got.output).toBe(0);
    expect(spansOf(JSON.parse(got.stdout))).toHaveLength(4);
  });

  it('exits 3 without a key', () => {
    const got = cli(['--repo', REPO, '42'], goodGh());
    expect(got.status, got.output).toBe(3);
    expect(got.output).toMatch(/ABSTAINED.*HONEYCOMB_API_KEY/);
  });

  it('exits 1 when Honeycomb refuses', () => {
    // A preload swaps `fetch`, so the real command runs without a network.
    const fake = `globalThis.fetch=async()=>new Response('down',{status:500})`;
    const got = cli(['--repo', REPO, '42'], {
      ...goodGh(),
      HONEYCOMB_API_KEY: KEY,
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(fake)}`,
    });
    expect(got.status, got.output).toBe(1);
    expect(got.output).toMatch(/Honeycomb: answered 500: down/);
  });

  it('prints its message on one line, so no reply can pose as a workflow command', () => {
    const got = cli(['--repo', REPO, '--dry-run', '42'], {
      ...withGh(`console.error('bad\\r\\n::error::spoof'); process.exit(1);`),
    });
    expect(got.status, got.output).toBe(3);
    expect(got.output).toMatch(/bad ::error::spoof/);
    expect(got.output).not.toMatch(/^::/m);
  });
});

describe('ci-traces.yml', () => {
  interface Step {
    uses?: string;
    with?: Record<string, unknown>;
    env?: Record<string, string>;
    run?: string;
  }
  interface Workflow {
    name: string;
    on: { workflow_run: { workflows: string[]; types: string[] } };
    permissions: Record<string, string>;
    jobs: Record<string, { if?: string; steps: Step[] }>;
  }
  const read = (file: string) => readFileSync(join(WORKFLOWS, file), 'utf8');
  const parse = (file: string) => loadYaml(read(file)) as Workflow;
  const wf = () => parse('ci-traces.yml');
  const steps = () => Object.values(wf().jobs).flatMap((j) => j.steps);

  it('watches the four workflows by the names they have today', () => {
    // workflow_run matches on `name:`, so a rename would silently stop the data.
    const names = [
      'guardian.yml',
      'guardian-queue.yml',
      'harness.yml',
      'harness-quality.yml',
    ].map((file) => parse(file).name);
    const { workflows, types } = wf().on.workflow_run;
    expect([...workflows].sort()).toEqual(names.sort());
    expect(types).toEqual(['completed']);
  });

  it('runs only code from main, with a read-only token', () => {
    const checkout = steps().filter((s) =>
      s.uses?.startsWith('actions/checkout'),
    );
    expect(checkout).toHaveLength(1);
    expect(checkout[0]!.with).toEqual({ 'persist-credentials': false });
    expect(wf().permissions).toEqual({ actions: 'read', contents: 'read' });
    for (const s of steps()) expect(s.run ?? '').not.toContain('${{');
  });

  it('gives the key to the export step alone', () => {
    expect(read('ci-traces.yml').match(/secrets\./g)).toHaveLength(1);
    const holders = steps().filter((s) => s.env?.HONEYCOMB_API_KEY);
    expect(holders).toHaveLength(1);
  });

  it('runs exactly the export command, so its exit code is the step result', () => {
    const commands = steps().flatMap((s) => (s.run ? [s.run] : []));
    expect(commands.map((c) => c.replace(/\\\n\s*/g, '').trim())).toEqual([
      'node scripts/ci-trace-export.mjs --repo "$GITHUB_REPOSITORY" --attempt "$RUN_ATTEMPT" "$RUN_ID"',
    ]);
  });

  it('skips runs still waiting for approval, which have no jobs yet', () => {
    const [only] = Object.values(wf().jobs);
    expect(only!.if).toContain(
      "github.event.workflow_run.conclusion != 'action_required'",
    );
  });
});
