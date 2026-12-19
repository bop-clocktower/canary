/**
 * `site-deploy.yml` publishes to the public web (#1151, criteria 22-24). These
 * run its own step bodies under `bash -e`, the shell Actions gives a step with
 * no `shell:`, because what matters is what the job does when something fails.
 */

import { spawnSync } from 'node:child_process';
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

import { load as loadYaml } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string) => readFileSync(join(REPO_ROOT, rel), 'utf8');

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Job {
  needs?: string;
  if?: string;
  env?: Record<string, string>;
  steps: Step[];
}
const text = read('.github/workflows/site-deploy.yml');
const wf = loadYaml(text) as {
  on: Record<string, unknown>;
  jobs: Record<'build' | 'deploy', Job>;
};
const { build, deploy } = wf.jobs;
const bodyOf = (job: Job, name: string) => {
  const step = job.steps.find((s) => s.name === name);
  if (!step?.run) throw new Error(`no step "${name}"`);
  return step.run;
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'site-deploy-'));
  dirs.push(d);
  return d;
}

/** Runs a step body as Actions would; `stubs` go first on PATH. */
function runStep(
  body: string,
  env: Record<string, string>,
  stubs: Record<string, string> = {},
  cwd = REPO_ROOT,
) {
  const bin = tmp();
  for (const [name, script] of Object.entries(stubs))
    writeFileSync(join(bin, name), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
  const summary = join(bin, 'summary.md');
  writeFileSync(summary, '');
  const r = spawnSync('bash', ['-e', '-c', body], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env['PATH']}`,
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_REF_NAME: 'main',
      GITHUB_SHA: 'a'.repeat(40),
      ...env,
    },
  });
  return {
    status: r.status,
    out: `${r.stdout}${r.stderr}`,
    summary: readFileSync(summary, 'utf8'),
  };
}

describe('site-deploy.yml triggers and secrets', () => {
  it('runs daily and on dispatch, and on nothing else', () => {
    expect(Object.keys(wf.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
  });

  it('keeps the deploy token away from the job that runs repo code', () => {
    expect(JSON.stringify(build)).not.toContain('VERCEL_TOKEN');
    expect(JSON.stringify(deploy)).toContain('secrets.VERCEL_TOKEN');
    expect(deploy.steps.some((s) => s.uses?.includes('checkout'))).toBe(false);
  });

  it('deploys only what the build job finished, and only from main', () => {
    expect(deploy.needs).toBe('build');
    expect(deploy.if).toBe("github.ref == 'refs/heads/main'");
  });

  it('checks for leaks after building and before uploading', () => {
    const names = build.steps.map((s) => s.name);
    const order = ['Build the site', 'Leak check', 'Upload the site'];
    const at = order.map((n) => names.indexOf(n));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // It is the directory that was built that is checked and uploaded.
    expect(bodyOf(build, 'Leak check')).toContain('.vercel/output/static');
  });

  it('pins the Vercel CLI exactly', () => {
    const step = deploy.steps.find((s) => s.name === 'Deploy')!;
    expect(step.env!['VERCEL_CLI']).toMatch(/^vercel@\d+\.\d+\.\d+$/);
  });
});

describe('the deploy job (criterion 23)', () => {
  const secrets = {
    VERCEL_TOKEN: 't',
    VERCEL_ORG_ID: 'o',
    VERCEL_PROJECT_ID: 'p',
  };
  const body = bodyOf(deploy, 'Require the Vercel secrets');

  it.each(Object.keys(secrets))('says NOT DEPLOYED without %s', (name) => {
    const r = runStep(body, { ...secrets, [name]: '' });
    expect(r.status).toBe(1);
    expect(r.summary).toContain(`NOT DEPLOYED: missing ${name}.`);
  });

  it('goes on when all three are there', () => {
    const r = runStep(body, secrets);
    expect([r.status, r.summary]).toEqual([0, '']);
  });

  it('fails when the deploy itself fails', () => {
    const run = (code: number) =>
      runStep(
        bodyOf(deploy, 'Deploy'),
        { VERCEL_CLI: 'vercel@0.0.0' },
        { npx: `echo https://x.example; exit ${code}` },
        tmp(),
      );
    expect(run(1).status).toBe(1);
    expect(run(0).summary).toContain('Deployed: https://x.example');
  });
});

describe('the suites (criterion 22)', () => {
  it.each([
    ['Run ts-engine', 'npx'],
    ['Run skills', 'npx'],
    ['Run reporter', 'node'],
  ])('%s: a failing suite is warned about, not fatal', (name, tool) => {
    const r = runStep(
      bodyOf(build, name),
      { REPORTS: tmp() },
      { timeout: 'shift; exec "$@"', [tool]: 'exit 7' },
      tmp(),
    );
    expect(r.status).toBe(0);
    expect(r.out).toContain('exited 7');
  });

  it('skips a suite whose browser could not be installed, and says so', () => {
    const r = runStep(
      bodyOf(build, 'Run skills-e2e'),
      { REPORTS: tmp(), CRY_E2E_PROJECT: join(tmp(), 'p') },
      { node: 'exit 1' },
      tmp(),
    );
    expect(r.status).toBe(0);
    expect(r.out).toContain('did not run');
  });

  it('runs every suite the site declares, under the same name', () => {
    const declared = JSON.parse(read('.github/site/canary-site.config.json'))
      .suites as { suite: string }[];
    const loop = /for report in ([^;]+);/.exec(
      bodyOf(build, 'Record the runs'),
    )![1]!;
    const recorded = loop.split(' ').map((f) => f.replace(/\.\w+$/, ''));
    expect(recorded).toEqual(declared.map((s) => s.suite));
    for (const file of loop.split(' ')) expect(text).toContain(`/${file}"`);
  });
});

const JUNIT = (status: string) =>
  `<testsuites><testsuite name="s"><testcase name="a" file="a.test.js" time="0.1">${status}</testcase></testsuite></testsuites>`;

describe('recording, building and checking a real site', () => {
  /** The build job's own steps over one report, with the real commands. */
  function pipeline(report: string | null) {
    const root = tmp();
    const env = {
      REPORTS: join(root, 'reports'),
      HISTORY: join(root, 'history', 'history.jsonl'),
      SITE: join(root, 'site'),
      CANARY_PROPRIETARY_DENYLIST: 'Zorbatron',
      CANARY_DENYLIST_FILE: join(root, 'none'),
    };
    for (const d of [env.REPORTS, join(root, 'history'), env.SITE])
      mkdirSync(d, { recursive: true });
    if (report !== null)
      writeFileSync(join(env.REPORTS, 'reporter.xml'), report);
    const step = (name: string) => runStep(bodyOf(build, name), env);
    return {
      record: step('Record the runs'),
      trim: step('Trim the history'),
      site: step('Build the site'),
      leaks: step('Leak check'),
      env,
      out: join(env.SITE, '.vercel', 'output'),
    };
  }

  it('publishes a failing suite as failing', () => {
    const r = pipeline(JUNIT('<failure/>'));
    expect(r.record.status, r.record.out).toBe(0);
    expect(r.record.out).toContain('ts-engine wrote no report');
    expect(r.trim.status, r.trim.out).toBe(0);
    expect(r.site.status, r.site.out).toBe(0);
    const feed = JSON.parse(
      readFileSync(join(r.out, 'static', 'canary', 'site.json'), 'utf8'),
    );
    expect(feed.runs.map((x: any) => [x.run.suite, x.run.status])).toEqual([
      ['reporter', 'failed'],
    ]);
    expect(feed.scopes.map((s: any) => s.id)).toEqual(['canary']);
    expect(existsSync(join(r.out, 'config.json'))).toBe(true);
    expect(r.leaks.status, r.leaks.out).toBe(0);
    expect(r.leaks.summary).toMatch(/clean, \d+ file\(s\) checked/);
  });

  it('fails the build when no suite has ever reported', () => {
    const r = pipeline(null);
    expect(r.record.status).toBe(0);
    expect(r.site.status).not.toBe(0);
    expect(existsSync(join(r.out, 'static'))).toBe(false);
  });

  it('stops on a report it cannot read: that fault is ours, not a suite', () => {
    expect(pipeline('not a report').record.status).not.toBe(0);
  });

  it('skips a report with no results, like no report at all', () => {
    const r = pipeline('<testsuites></testsuites>');
    expect(r.record.status, r.record.out).toBe(0);
    expect(r.record.out).toContain('reporter reported no results');
  });

  it('fails on a leak, though the check is piped to the summary', () => {
    const r = pipeline(JUNIT('').replace('name="a"', 'name="for Zorbatron"'));
    expect(r.site.status, r.site.out).toBe(0);
    expect(r.leaks.status).toBe(1);
    expect(r.leaks.summary).not.toContain('Zorbatron');
  });
});

describe('the Vercel output config', () => {
  it('sends a site without its slash to the one with it, and no file', () => {
    const { version, routes } = JSON.parse(
      read('.github/site/vercel-output.json'),
    );
    expect(version).toBe(3);
    const to = (path: string) =>
      new RegExp(routes[0].src).test(path)
        ? path.replace(new RegExp(routes[0].src), routes[0].headers.Location)
        : null;
    expect(to('/demo')).toBe('/demo/');
    // Relative links on a site's page need the slash; these must be left alone.
    for (const p of ['/', '/demo/', '/kit/page.css', '/demo/site.json'])
      expect(to(p), p).toBeNull();
  });
});
