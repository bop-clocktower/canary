// The build half of .github/workflows/site-deploy.yml over real reports, with
// the real commands (#1151, criteria 22-24): record, trim, build, leak check.
//
// Here and not in ts/test because it runs the built engine, which this suite
// requires anyway (engine-precondition.ts). The workflow's other rules are in
// ts/test/site-deploy-workflow.test.ts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
// js-yaml is the engine's dependency; this package does not have one.
const { load } = createRequire(path.join(ROOT, 'ts', 'package.json'))(
  'js-yaml',
);
const steps: { name?: string; run?: string }[] = load(
  fs.readFileSync(path.join(ROOT, '.github/workflows/site-deploy.yml'), 'utf8'),
).jobs.build.steps;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

/** Fixed, and before any real clock a broken suite's own run is dated with. */
const DAY_ONE = Date.parse('2026-12-01T06:00:00Z');

type Reports = Record<string, string>;
const junit = (body: string) => `<testsuites>${body}</testsuites>`;
const test = (name: string, body = '') =>
  `<testcase name="${name}" file="npm/a.test.js" time="0.1">${body}</testcase>`;
const vitest = (assertionResults: object[], success = false) =>
  JSON.stringify({
    success,
    startTime: 'DAY',
    testResults: [
      { name: path.join(ROOT, 'agents/skills/test/a.ts'), assertionResults },
    ],
  });

/** A day's runs, one step set per entry of `days`, over one history. */
function pipeline(...days: Reports[]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-pipeline-'));
  dirs.push(root);
  const env = {
    HISTORY: path.join(root, 'history.jsonl'),
    SITE: path.join(root, 'site'),
    GITHUB_STEP_SUMMARY: path.join(root, 'summary.md'),
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_REF_NAME: 'main',
    GITHUB_SHA: 'a'.repeat(40),
    CANARY_PROPRIETARY_DENYLIST: 'Zorbatron',
    CANARY_DENYLIST_FILE: path.join(root, 'none'),
  };
  fs.mkdirSync(env.SITE);
  const step = (name: string, more = {}) => {
    const body = steps.find((s) => s.name === name)!.run!;
    const r = spawnSync('bash', ['-e', '-c', body], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, ...env, ...more },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const records = days.map((files, i) => {
    const REPORTS = path.join(root, `reports-${i}`);
    fs.mkdirSync(REPORTS);
    for (const [name, text] of Object.entries(files))
      fs.writeFileSync(
        path.join(REPORTS, name),
        text.replace('"DAY"', String(DAY_ONE + i * 3_600_000)),
      );
    return step('Record the runs', { REPORTS, GITHUB_RUN_ID: `${i}` });
  });
  const trim = step('Trim the history');
  const site = step('Build the site');
  const out = path.join(env.SITE, '.vercel', 'output');
  const leaks = step('Leak check');
  const feedFile = path.join(out, 'static', 'reports', 'canary', 'site.json');
  const runs = fs.existsSync(feedFile)
    ? JSON.parse(fs.readFileSync(feedFile, 'utf8')).runs
    : [];
  const summary = fs.existsSync(env.GITHUB_STEP_SUMMARY)
    ? fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8')
    : '';
  return { records, trim, site, leaks, out, runs, summary };
}

/** The status the page gives a suite: its newest run's. */
const latest = (runs: any[], suite: string) =>
  runs
    .filter((r) => r.run.suite === suite)
    .sort((a, b) => b.run.finished_at.localeCompare(a.run.finished_at))[0]?.run
    .status;

describe('site-deploy.yml, the build job', () => {
  it('publishes a failing suite as failing', () => {
    const r = pipeline({
      'reporter.xml': junit(test('a', '<failure/>')),
      'reporter.exit': '1',
    });
    expect(r.records[0].status, r.records[0].out).toBe(0);
    expect(r.records[0].out).toContain('ts-engine wrote no report');
    expect(r.trim.status, r.trim.out).toBe(0);
    expect(r.site.status, r.site.out).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(latest(r.runs, 'reporter')).toBe('failed');
    expect(fs.existsSync(path.join(r.out, 'config.json'))).toBe(true);
    const page = (rel: string) =>
      fs.readFileSync(path.join(r.out, 'static', rel, 'index.html'), 'utf8');
    expect(page('reports')).toContain('sites.json');
    // Our deploy adds Web Analytics; barda's own output stays host-neutral.
    for (const rel of ['reports', 'reports/canary', 'reports/demo']) {
      expect(page(rel)).toContain('src="/_vercel/insights/script.js"');
    }
    // Canary's own results are public and not advertised: built at their
    // address, off the picker, and out of search results.
    const listed = JSON.parse(
      fs.readFileSync(path.join(r.out, 'static/reports/sites.json'), 'utf8'),
    ).sites.map((s: any) => s.slug);
    expect(listed).toEqual(['demo']);
    expect(page('reports/canary')).toContain('content="noindex"');
    expect(page('reports/demo')).not.toContain('content="noindex"');
    // The logo leaves the reports for the product site's home page.
    for (const rel of ['reports', 'reports/demo', 'reports/canary'])
      expect(page(rel), rel).toContain('<a class="home" href="/"');
    expect(r.leaks.status, r.leaks.out).toBe(0);
    expect(r.summary).toMatch(/clean, \d+ file\(s\) checked/);
  });

  const good = vitest([{ fullName: 'a', status: 'passed', duration: 5 }], true);
  // Day one is good and day two breaks: the page must show day two.
  it.each([
    ['no file loads', 'skills.json', vitest([])],
    [
      'the setup throws at once',
      'skills.json',
      vitest([{ fullName: 'a', status: 'failed', duration: 0 }]),
    ],
    ['one file does not load and the rest pass', 'skills.json', good],
    ['the report is not JSON', 'skills.json', '{"testResults": ['],
  ])('shows a suite as failed when %s', (_why, file, report) => {
    const r = pipeline(
      { [file]: good, 'skills.exit': '0' },
      { [file]: report, 'skills.exit': '1' },
    );
    expect(r.records[1].status, r.records[1].out).toBe(0);
    expect(r.site.status, r.site.out).toBe(0);
    expect(latest(r.runs, 'skills')).toBe('failed');
  });

  it('records the other suites when a timeout cuts one report off', () => {
    const r = pipeline({
      'skills.json': good,
      'skills.exit': '0',
      'reporter.xml': `<testsuites>${test('a')}`,
      'reporter.exit': '124',
    });
    expect(r.records[0].status, r.records[0].out).toBe(0);
    expect(latest(r.runs, 'skills')).toBe('passed');
    expect(latest(r.runs, 'reporter')).toBe('failed');
  });

  it('labels what every declared suite ran against', () => {
    const declared = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, '.github/site/canary-site.config.json'),
        'utf8',
      ),
    ).suites.map((s: { suite: string }) => s.suite);
    const files = declared.map((s: string) =>
      s === 'reporter' ? [`${s}.xml`, junit(test('a'))] : [`${s}.json`, good],
    );
    const r = pipeline(Object.fromEntries(files));
    expect(r.site.status, r.site.out).toBe(0);
    expect(
      Object.fromEntries(
        r.runs.map((x: any) => [x.run.suite, x.run.ran_against]),
      ),
    ).toEqual({
      'ts-engine': 'mocked',
      skills: 'mocked',
      reporter: 'mocked',
      'skills-e2e': 'fake-backend',
    });
    expect(r.runs).toHaveLength(declared.length);
  });

  // The stand-in for a broken report is not a test that ran against anything.
  it('gives a run that did not finish no label', () => {
    const r = pipeline({ 'skills.json': '{', 'skills.exit': '1' });
    expect(latest(r.runs, 'skills')).toBe('failed');
    expect(r.runs[0].run).not.toHaveProperty('ran_against');
  });

  it('builds nothing when no suite has ever reported', () => {
    const r = pipeline({});
    expect(r.records[0].status).toBe(0);
    expect(r.site.status).not.toBe(0);
    expect(fs.existsSync(path.join(r.out, 'static'))).toBe(false);
  });

  it('fails on a leak, though the check is piped to the summary', () => {
    const r = pipeline({ 'reporter.xml': junit(test('for Zorbatron')) });
    expect(r.site.status, r.site.out).toBe(0);
    expect(r.leaks.status).toBe(1);
    expect(`${r.leaks.out}${r.summary}`).not.toContain('Zorbatron');
  });
});
