/**
 * Every CI job that runs one of canary's suites on a PR uploads its results
 * under its own name, so `canary audit` can say which jobs ran the same tests.
 * A job left out would make its repeats invisible, not absent.
 *
 * Offline: parses `.github/workflows/*.yml` as data.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './required-checks-testkit.js';

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  name?: string;
  steps?: Step[];
}

// site-deploy.yml and browser-e2e.yml are left out: neither runs on every PR.
const FILES = [
  'harness-quality.yml',
  'guardian.yml',
  'guardian-queue.yml',
  'dogfood.yml',
];
const RUNS_A_SUITE = /npm (--prefix \S+ )?(run )?test(:coverage)?( |$)/m;
const RESULTS_DIR = '/tmp/test-results';

const jobsIn = (file: string): [string, Job][] => {
  const text = readFileSync(
    join(REPO_ROOT, '.github', 'workflows', file),
    'utf-8',
  );
  return Object.entries((loadYaml(text) as { jobs: Record<string, Job> }).jobs);
};
const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const suiteJobs = FILES.flatMap((file) =>
  jobsIn(file)
    .filter(([, job]) =>
      (job.steps ?? []).some((s) => RUNS_A_SUITE.test(s.run ?? '')),
    )
    .map(([id, job]) => ({ where: `${file} ${id}`, id, job })),
);

describe('test results for canary audit', () => {
  it('finds the jobs that run a suite', () => {
    expect(suiteJobs.map((j) => j.where)).toEqual([
      'harness-quality.yml ts-validate',
      'harness-quality.yml npm-validate',
      'harness-quality.yml skills-validate',
      'guardian.yml guardian',
      'guardian-queue.yml guardian',
      'dogfood.yml fleet-health',
    ]);
  });

  it.each(suiteJobs)('$where writes and uploads JUnit', ({ id, job }) => {
    const steps = job.steps!;
    const suites = steps.flatMap(
      (s) => s.run?.split('\n').filter((l) => RUNS_A_SUITE.test(l)) ?? [],
    );
    const written = steps.flatMap(
      (s) => s.run?.match(/\/tmp\/test-results\/[\w-]+\.xml/g) ?? [],
    );
    expect(new Set(written).size).toBe(suites.length);

    const upload = steps.find((s) => s.with?.['path'] === RESULTS_DIR);
    expect(upload?.uses).toMatch(/^actions\/upload-artifact@/);
    expect(upload!.with!['name']).toBe(slug(job.name ?? id));
  });
});
