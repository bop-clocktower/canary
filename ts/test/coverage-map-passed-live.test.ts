/**
 * How many journeys passed live, graded and printed (ADR 0057). Every map
 * here is built from a real root, so the label goes the whole way: run file,
 * mock check, grading, report.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildFromRoot } from '../src/coverage-map/build.js';
import type { GradedMap } from '../src/coverage-map/grading/types.js';
import { toJson } from '../src/coverage-map/report/export.js';
import { renderMarkdown } from '../src/coverage-map/report/render.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
);
const NOW = { nowMs: Date.parse('2026-12-22T00:00:00Z') };
const LOGIN = 'web/e2e/login.spec.ts';
const PAY = 'web/e2e/pay.spec.ts';
const UNIT = 'web/lib/points.test.ts';
const JAVA = 'web/e2e/src/test/java/LoginTest.java';
const e2e = (body: string): string =>
  `import { test } from '@playwright/test';
test('t', async ({ page }) => {
  ${body}
});
`;
const FILES = {
  'web/package.json': '{"name":"web"}',
  [LOGIN]: e2e("await page.goto('/login');"),
  [PAY]: e2e('await route.fulfill({});'),
  [UNIT]: "test('adds', () => {});\n",
};
const SIGN_IN = { id: 'sign-in', name: 'Sign in', ui: true, paths: [LOGIN] };
const JOURNEYS = [
  SIGN_IN,
  { id: 'pay', name: 'Pay', ui: true, paths: [PAY, UNIT] },
];
type Result = [file: string, label?: string | null | undefined];

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cm-passed-live-'));
  for (const [rel, text] of Object.entries(FILES)) put(rel, text);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function put(rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

function mapOf(
  results: Result[],
  journeys: object[] = JOURNEYS,
  manifest: object = {},
): GradedMap {
  put(
    '.canary/coverage.json',
    JSON.stringify({
      schema: 'canary.coverage-config/1',
      journeys,
      ...manifest,
    }),
  );
  put(
    'run.json',
    JSON.stringify({
      contract: 'canary.run/1',
      run: { started_at: '2026-12-20T10:00:00Z' },
      results: results.map(([file, label], i) => ({
        title: `t${i}`,
        file,
        status: 'passed',
        ...(label === undefined ? {} : { ran_against: label }),
      })),
    }),
  );
  const r = buildFromRoot(dir, { runs: ['run.json'], ...NOW });
  if (r.map === null) throw new Error(r.errors.join('\n'));
  return r.map;
}

describe('grading which journeys passed live', () => {
  it('counts a journey whose e2e test passed live', () => {
    const m = mapOf([[LOGIN, 'live']]);
    expect(m.headline).toMatchObject({ passedLive: 1, journeys: 2 });
    const signIn = m.journeys.find((j) => j.id === 'sign-in');
    expect(signIn?.graded.ui_e2e.ranAgainst).toMatchObject({ live: 1 });
  });

  it.each([undefined, 'mocked', 'fake-backend', null])(
    'does not count a pass labelled %s',
    (label) => {
      const m = mapOf([
        [LOGIN, label],
        [UNIT, 'mocked'],
      ]);
      expect(m.headline.passedLive).toBe(0);
    },
  );

  it('does not count a live pass of a unit test, or one with a mock', () => {
    expect(mapOf([[UNIT, 'live']]).headline.passedLive).toBe(0);
    const m = mapOf([[PAY, 'live']]);
    expect(m.headline.passedLive).toBe(0);
    expect(m.grading.ranAgainst.disputes).toEqual([
      { file: PAY, line: 3, pattern: 'route.fulfill' },
    ]);
  });

  it('has no count when nothing is labelled, never 0', () => {
    expect(mapOf([[LOGIN]]).headline.passedLive).toBeNull();
  });

  it('counts a result once when two journeys share its file', () => {
    const shared = [SIGN_IN, { ...SIGN_IN, id: 'again', name: 'Again' }];
    const m = mapOf([[LOGIN, 'live']], shared);
    expect(m.headline.passedLive).toBe(2);
    expect(m.grading.ranAgainst.inWindow.live).toBe(1);
  });

  it('leaves an excluded journey out of both numbers', () => {
    // Only a journey from a template can be excluded.
    put(
      '.canary/coverage-templates/acme/app.json',
      JSON.stringify({
        schema: 'canary.coverage-template/1',
        id: 'acme:app',
        match: { kinds: ['mfe'], paths: ['**'] },
        journeys: [{ id: 'sign-in', name: 'Sign in', ui: true }],
      }),
    );
    const issue = 'https://github.com/acme/app/issues/1';
    const m = mapOf(
      [[LOGIN, 'live']],
      [{ id: 'sign-in', paths: [LOGIN] }, JOURNEYS[1]!],
      {
        extends: ['acme:app'],
        notApplicable: [{ journey: 'sign-in', reason: 'Retired', issue }],
      },
    );
    expect(m.headline).toMatchObject({ passedLive: 0, journeys: 1 });
    expect(m.grading.ranAgainst.inWindow.live).toBe(0);
  });

  it('only adds keys to the JSON it printed before labels', () => {
    const graded = join(FIXTURES, 'monorepo-graded');
    const r = buildFromRoot(join(FIXTURES, 'monorepo'), {
      config: join(graded, 'coverage.json'),
      results: [join(graded, 'vitest.json')],
      cwd: join(FIXTURES, 'monorepo'),
      ...NOW,
    });
    if (r.map === null) throw new Error(r.errors.join('\n'));
    const before = JSON.parse(
      readFileSync(join(graded, 'before-labels.json'), 'utf-8'),
    ) as object;
    // toMatchObject also fails on an array of another length.
    expect(JSON.parse(JSON.stringify(toJson(r.map)))).toMatchObject(before);
  });
});

describe('reporting which journeys passed live', () => {
  it('prints the count, the results by label, and each dispute', () => {
    const md = renderMarkdown(
      mapOf([
        [LOGIN, 'live'],
        [PAY, 'live'],
        [UNIT, 'mocked'],
        [UNIT, 'mocked'],
        [UNIT],
      ]),
    );
    expect(md).toContain('**1 of 2 journeys passed live**');
    expect(md).toContain(
      "Results in the window, on the journeys' test files: 1 live, 1 disputed, 2 mocked, 1 unknown",
    );
    expect(md).toContain('Disputed, in any test file (1):');
    expect(md).toContain(`- ${PAY}:3 labelled live, but uses route.fulfill`);
    expect(md).not.toMatch(/could not be read|not checked for|not one of/);
  });

  it('says how to label when nothing is, and claims no count', () => {
    const md = renderMarkdown(mapOf([[LOGIN]]));
    expect(md).toContain('No result says what it ran against');
    expect(md).toContain('--ran-against');
    expect(md).not.toMatch(/passed live/);
  });

  it('names the files it could not check, and the labels it could not use', () => {
    const md = renderMarkdown(
      mapOf([
        ['web/e2e/gone.spec.ts', 'live'],
        [JAVA, 'live'],
        [LOGIN, 'prod'],
      ]),
    );
    expect(md).toMatch(/could not be read, so unknown \(1\): .*gone\.spec\.ts/);
    expect(md).toMatch(/not checked for mocks .*\(1\): .*LoginTest\.java/);
    expect(md).toMatch(/Label not one of .*\(1\): .*login\.spec\.ts/);
  });

  it('adds nothing when there is no journey to grade', () => {
    const md = renderMarkdown(mapOf([[LOGIN, 'live']], []));
    expect(md).not.toMatch(/passed live|ran against/);
  });
});
