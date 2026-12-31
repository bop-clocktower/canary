/**
 * `site-deploy.yml` publishes to the public web (#1151, criteria 22-24). These
 * run its own step bodies under `bash -e`, the shell Actions gives a step with
 * no `shell:`, because what matters is what the job does when something fails.
 * The steps that need a built engine are run by
 * `agents/skills/test/site-deploy-pipeline.test.ts`: this job has no build.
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
  if?: string;
  with?: Record<string, unknown>;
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
  jobs: Record<'build' | 'deploy' | 'journeys', Job>;
};
const { build, deploy, journeys } = wf.jobs;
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
  it('runs daily, on dispatch and on a push to dev, and on nothing else', () => {
    expect(Object.keys(wf.on).sort()).toEqual([
      'push',
      'schedule',
      'workflow_dispatch',
    ]);
    expect(wf.on['push']).toEqual({ branches: ['dev'] });
  });

  it('keeps the deploy token away from the job that runs repo code', () => {
    expect(JSON.stringify(build)).not.toContain('VERCEL_TOKEN');
    expect(JSON.stringify(deploy)).toContain('secrets.VERCEL_TOKEN');
    expect(deploy.steps.some((s) => s.uses?.includes('checkout'))).toBe(false);
  });

  it('deploys only what the build job finished', () => {
    expect(deploy.needs).toBe('build');
  });

  it('runs every critical journey on the public site, after the deploy', () => {
    expect(journeys.needs).toBe('deploy');
    expect(JSON.stringify(journeys)).not.toContain('secrets.');
    const run = journeys.steps.find(
      (s) => s.name === 'Run every critical journey',
    );
    // With `--base` it would run only what one change needs.
    expect(run?.run).toBe('node ts/bin/canary.js verify');
    expect(run?.env).toEqual({
      SITE_URL:
        "${{ github.ref_name == 'main' && 'https://meet-canary.vercel.app' || 'https://canary-is-testing.vercel.app' }}",
    });
  });

  it('checks for leaks after building and before uploading', () => {
    const names = build.steps.map((s) => s.name);
    const order = [
      'Build the product site',
      'Build the site',
      'Leak check',
      'Upload the site',
    ];
    const at = order.map((n) => names.indexOf(n));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // It is the directory that was built that is checked and uploaded.
    expect(bodyOf(build, 'Leak check')).toContain('.vercel/output/static');
  });

  it('pins the Vercel CLI exactly, and installs it without the token', () => {
    const withToken = deploy.steps
      .filter((s) => JSON.stringify(s).includes('VERCEL_TOKEN }}'))
      .map((s) => s.name);
    expect(withToken).toEqual([
      'Require main or dev, and the Vercel secrets',
      'Deploy',
    ]);
    expect(JSON.stringify(deploy.env ?? {})).toBe('{}');
    expect(bodyOf(deploy, 'Install the Vercel CLI')).toMatch(
      / vercel@\d+\.\d+\.\d+$/m,
    );
  });

  // Any of these would let an unchecked or empty site through, or turn a run
  // that published nothing green.
  /** The steps a manual run skips. Every other step always runs. */
  const SUITE_STEPS = [
    'Run ts-engine',
    'Run skills',
    'Run reporter',
    'Run skills-e2e',
    'Record the runs',
    'Trim the history',
    'Save the history',
  ];

  it('lets nothing step around a failed check', () => {
    for (const job of [build, deploy, journeys]) {
      expect(job).not.toHaveProperty('continue-on-error');
      expect(job.if).toBeUndefined();
      for (const s of job.steps) {
        expect(s, s.name).not.toHaveProperty('continue-on-error');
        expect(s.if, s.name).toBe(
          job === build && SUITE_STEPS.includes(s.name ?? '')
            ? "steps.suites.outputs.run == 'true'"
            : s.name === 'Keep the traces of failed tests'
              ? 'failure()'
              : undefined,
        );
      }
    }
    const names = build.steps.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(SUITE_STEPS));
    const step = (name: string) => build.steps.find((s) => s.name === name)!;
    expect(step('Leak check').env).toEqual({
      CANARY_PROPRIETARY_DENYLIST: '${{ secrets.CANARY_PROPRIETARY_DENYLIST }}',
    });
    expect(step('Upload the site').with).toMatchObject({
      path: '.site/.vercel/output',
      'include-hidden-files': true,
      'if-no-files-found': 'error',
    });
    const site = bodyOf(build, 'Build the site');
    expect(site).toMatch(/\/starling\/\S* --strict/);
    expect(site).toMatch(/\/barda\/\S* --strict/);
  });

  // On main, only a manual run that has recorded results to show may skip the
  // suites. dev never runs them: its runs would land in main's store.
  it.each([
    ['main', 'schedule', true, '', 'true'],
    ['main', 'schedule', false, '', 'true'],
    ['main', 'workflow_dispatch', true, 'false', 'false'],
    ['main', 'workflow_dispatch', false, 'false', 'true'],
    ['main', 'workflow_dispatch', true, 'true', 'true'],
    ['dev', 'push', true, '', 'false'],
    ['dev', 'push', false, '', 'false'],
    ['dev', 'workflow_dispatch', true, 'true', 'false'],
  ])(
    '%s, %s, history=%s, run_suites=%s: %s',
    (branch, event, hasHistory, ask, run) => {
      const dir = tmp();
      const history = join(dir, 'history.jsonl');
      const output = join(dir, 'output');
      // A cache miss leaves no file; an empty one must read the same way.
      writeFileSync(history, hasHistory ? '{}\n' : '');
      const r = spawnSync(
        'bash',
        ['-e', '-c', bodyOf(build, 'Say what history was restored')],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            HISTORY: history,
            MATCHED: 'site-history-1',
            EVENT: event,
            RUN_SUITES: ask,
            BRANCH: branch,
            GITHUB_OUTPUT: output,
          },
        },
      );
      expect(r.status, r.stderr).toBe(0);
      expect(readFileSync(output, 'utf8')).toBe(`run=${run}\n`);
    },
  );

  it('skips the suites on a manual run unless asked', () => {
    const input = (wf.on as any).workflow_dispatch.inputs.run_suites;
    expect(input).toMatchObject({ type: 'boolean', default: false });
    const step = build.steps.find((s) => (s as any).id === 'suites')!;
    expect(step.env).toMatchObject({ RUN_SUITES: '${{ inputs.run_suites }}' });
  });

  it('gives each attempt its own history entry, since entries never change', () => {
    const save = build.steps.find((s) => s.name === 'Save the history')!;
    expect(save.with!['key']).toContain('github.run_attempt');
  });
});

describe('the deploy job (criterion 23)', () => {
  const secrets = {
    VERCEL_TOKEN: 't',
    VERCEL_ORG_ID: 'o',
    VERCEL_PROJECT_ID: 'p',
    GITHUB_REF: 'refs/heads/main',
  };
  const body = bodyOf(deploy, 'Require main or dev, and the Vercel secrets');

  it.each(['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID'])(
    'says NOT DEPLOYED without %s',
    (name) => {
      const r = runStep(body, { ...secrets, [name]: '' });
      expect(r.status).toBe(1);
      expect(r.summary).toContain(`NOT DEPLOYED: ${name} is missing.`);
    },
  );

  it('says NOT DEPLOYED for a run on another branch, rather than skip', () => {
    const r = runStep(body, { ...secrets, GITHUB_REF: 'refs/heads/x' });
    expect(r.status).toBe(1);
    expect(r.summary).toContain(
      'NOT DEPLOYED: refs/heads/x is not main or dev.',
    );
  });

  it.each(['refs/heads/main', 'refs/heads/dev'])(
    'goes on from %s when all three are there',
    (ref) => {
      const r = runStep(body, { ...secrets, GITHUB_REF: ref });
      expect([r.status, r.summary]).toEqual([0, '']);
    },
  );

  /** Runs the Deploy step with a stub CLI; returns its calls too. */
  const deployWith = (ref: string, code = 0, aliasCode = 0) => {
    const temp = tmp();
    const bin = join(temp, 'vercel', 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    const calls = join(temp, 'calls');
    writeFileSync(
      join(bin, 'vercel'),
      `#!/bin/bash\necho "$*" >> "${calls}"\n` +
        `[ "$1" = alias ] && exit ${aliasCode}\n` +
        `echo https://x.example; exit ${code}\n`,
      { mode: 0o755 },
    );
    const r = runStep(
      bodyOf(deploy, 'Deploy'),
      { RUNNER_TEMP: temp, GITHUB_REF: ref },
      {},
      tmp(),
    );
    return {
      ...r,
      calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '',
    };
  };

  it('fails when the deploy itself fails', () => {
    expect(deployWith('refs/heads/main', 1).status).toBe(1);
    expect(deployWith('refs/heads/dev', 1).status).toBe(1);
    expect(deployWith('refs/heads/main').summary).toContain(
      'Deployed: https://x.example',
    );
  });

  it('publishes main to production and nothing else', () => {
    expect(deployWith('refs/heads/main').calls).toBe(
      'deploy --prebuilt --prod --yes\n',
    );
  });

  it('publishes dev as a preview and moves the preview address to it', () => {
    const r = deployWith('refs/heads/dev');
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toBe(
      'deploy --prebuilt --yes\n' +
        'alias set https://x.example canary-is-testing.vercel.app\n',
    );
  });

  it('fails when the preview address does not move', () => {
    expect(deployWith('refs/heads/dev', 0, 1).status).toBe(1);
  });
});

describe('the product site', () => {
  const body = bodyOf(build, 'Build the product site');

  it('is built, then put at the root of what is deployed', () => {
    const cwd = tmp();
    mkdirSync(join(cwd, 'site', 'dist', 'guides'), { recursive: true });
    writeFileSync(join(cwd, 'site', 'dist', 'index.html'), 'home');
    writeFileSync(join(cwd, 'site', 'dist', 'guides', 'index.html'), 'guides');
    const calls = join(cwd, 'calls');
    const stub = `echo "$(basename "$0") $*" >> "${calls}"`;
    const r = runStep(
      body,
      { SITE: join(cwd, 'out') },
      { node: stub, npm: stub },
      cwd,
    );
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(calls, 'utf8')).toContain(
      'npm run build --prefix site',
    );
    const root = join(cwd, 'out', '.vercel', 'output', 'static');
    expect(existsSync(join(root, 'index.html'))).toBe(true);
    expect(existsSync(join(root, 'guides', 'index.html'))).toBe(true);
  });

  it('stops the deploy when its build fails', () => {
    const cwd = tmp();
    mkdirSync(join(cwd, 'site', 'dist'), { recursive: true });
    const r = runStep(
      body,
      { SITE: join(cwd, 'out') },
      { node: 'exit 0', npm: 'exit 1' },
      cwd,
    );
    expect(r.status).toBe(1);
    expect(existsSync(join(cwd, 'out'))).toBe(false);
  });
});

describe('the suites (criterion 22)', () => {
  it.each([
    ['ts-engine', 'npx'],
    ['skills', 'npx'],
    ['reporter', 'node'],
  ])('%s: a failure is kept for the record, not fatal', (suite, tool) => {
    const reports = tmp();
    const r = runStep(
      bodyOf(build, `Run ${suite}`),
      { REPORTS: reports },
      { timeout: 'shift; exec "$@"', [tool]: 'exit 7' },
      tmp(),
    );
    expect(r.status).toBe(0);
    expect(readFileSync(join(reports, `${suite}.exit`), 'utf8')).toBe('7\n');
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

describe('the Vercel output config', () => {
  interface Redirect {
    src: string;
    status: number;
    headers: { Location: string };
    has?: { type: string; value: string }[];
  }
  const { version, routes: all } = JSON.parse(
    read('.github/site/vercel-output.json'),
  ) as { version: number; routes: Record<string, unknown>[] };
  // A `handle` starts a later phase. Before it, every route is a redirect.
  const handle = all.findIndex((r) => 'handle' in r);
  const routes = all.slice(0, handle) as unknown as Redirect[];
  /** Where the first matching route sends a request, or null. */
  const to = (path: string, host = 'meet-canary.vercel.app') => {
    const route = routes.find(
      (r) =>
        new RegExp(r.src).test(path) &&
        (r.has ?? []).every((h) => h.type === 'host' && h.value === host),
    );
    return route
      ? path.replace(new RegExp(route.src), route.headers.Location)
      : null;
  };

  it('sends a site without its slash to the one with it, and no file', () => {
    expect(version).toBe(3);
    expect(to('/reports')).toBe('/reports/');
    expect(to('/reports/demo')).toBe('/reports/demo/');
    // Relative links on a site's page need the slash; these must be left alone.
    for (const p of [
      '/',
      '/assets/canary-cry.png',
      '/reports/',
      '/reports/demo/',
      '/reports/kit/page.css',
      '/reports/demo/site.json',
      // Vercel Web Analytics posts here, and a redirect could lose the visit.
      '/_vercel/insights/view',
      '/_vercel/insights/event',
    ])
      expect(to(p), p).toBeNull();
  });

  // The reports used to be at the root of their own address.
  it('sends the old reports address to the same page under /reports/', () => {
    const old = 'canary-reports.vercel.app';
    const now = 'https://meet-canary.vercel.app/reports/';
    expect(to('/', old)).toBe(now);
    expect(to('/demo/', old)).toBe(`${now}demo/`);
    expect(to('/demo/site.json', old)).toBe(`${now}demo/site.json`);
    expect(routes.every((r) => r.status === 308)).toBe(true);
  });

  it("answers an address nothing is at with the site's own 404 page", () => {
    expect(all.slice(handle)).toEqual([
      { handle: 'error' },
      { src: '^/.*$', status: 404, dest: '/404.html' },
    ]);
    expect(read('site/src/pages/404.astro')).toContain('<Site');
  });
});
