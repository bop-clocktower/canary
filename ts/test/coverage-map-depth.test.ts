import { describe, expect, it } from 'vitest';

import {
  familyOf,
  isTestEvidence,
  normalizeLevel,
  runnerDepths,
} from '../src/coverage-map/depth.js';

describe('level aliases (one table)', () => {
  it.each([
    ['unit', 'unit'],
    ['component', 'unit'],
    ['integration', 'api'],
    ['contract', 'api'],
    ['e2e', 'ui_e2e'],
    ['browser-e2e', 'ui_e2e'],
    ['performance', 'perf'],
    ['accessibility', 'a11y'],
    [' Integration ', 'api'],
    ['manual', 'manual'],
  ] as const)('%s -> %s', (level, depth) => {
    expect(normalizeLevel(level)).toBe(depth);
  });

  it('returns null for an unknown level, prototype keys included', () => {
    expect(normalizeLevel('smoke')).toBeNull();
    expect(normalizeLevel('constructor')).toBeNull();
  });
});

describe('runner fallback', () => {
  const pw = "import { test } from '@playwright/test';\n";
  it.each([
    [
      'a/login.spec.ts',
      `${pw}test('x', async ({ page }) => {});`,
      ['ui_e2e'],
      [],
    ],
    [
      'a/api.spec.ts',
      `${pw}test('x', async ({ request }) => {});`,
      ['api'],
      [],
    ],
    ['a/m.test.ts', "import request from 'supertest';", ['api'], []],
    ['cypress/e2e/a.cy.ts', 'cy.visit("/")', ['ui_e2e'], []],
    [
      '.maestro/login.yaml',
      'appId: com.acme.app\n---\n- launchApp',
      ['ui_e2e'],
      ['device'],
    ],
    [
      'e2e/a.test.ts',
      "import { device } from 'detox';",
      ['ui_e2e'],
      ['device'],
    ],
    ['load/members.js', "import http from 'k6/http';", ['perf'], []],
    ['api/acme.postman_collection.json', '{}', ['api'], []],
    ['a/b.test.ts', "import { it } from 'vitest';", ['unit'], []],
    ['a/b.test.tsx', "import { axe } from 'jest-axe';", ['unit', 'a11y'], []],
    ['tests/test_points.py', 'def test_x(): pass', ['unit'], []],
  ] as const)('%s', (file, text, depths, tags) => {
    expect(runnerDepths(file, text)).toEqual({
      depths: [...depths],
      tags: [...tags],
    });
  });

  it('falls through to unit for a Playwright spec using neither page nor request, and finds none for a non-test', () => {
    expect(
      runnerDepths('a/x.spec.ts', `${pw}test('x', async () => {});`),
    ).toEqual({
      depths: ['unit'],
      tags: [],
    });
    expect(runnerDepths('load/notes.md', null)).toEqual({
      depths: [],
      tags: [],
    });
  });
});

describe('Playwright page fixture vs pagination (S2)', () => {
  const pw = "import { test } from '@playwright/test';\n";
  it.each([
    [
      'request test passing { page: 2 } as a query',
      `${pw}test('x', async ({ request }) => {\n  await request.get('/m', { params: { page: 2 } });\n});`,
      'api',
    ],
    [
      'request test reading body.page.size',
      `${pw}test('x', async ({ request }) => {\n  const body = await (await request.get('/m')).json();\n  expect(body.page.size).toBe(10);\n});`,
      'api',
    ],
    [
      'page fixture among others',
      `${pw}test('x', async ({ request, page }) => {\n  await request.get('/m');\n});`,
      'ui_e2e',
    ],
    [
      'page fixture in a hook',
      `${pw}test.beforeEach(async ({ page }) => {});\ntest('x', async ({ request }) => {});`,
      'ui_e2e',
    ],
    [
      'page used through a helper argument',
      `${pw}export async function signIn(page) {\n  await page.goto('/');\n}`,
      'ui_e2e',
    ],
    [
      'pagination arrow with a number parameter named page (T2)',
      `${pw}const list = async (page: number) => request.get('/items?page=' + page);\ntest('x', async ({ request }) => {\n  expect((await list(2)).ok()).toBeTruthy();\n});`,
      'api',
    ],
    [
      'pagination helper with a defaulted page parameter (T2)',
      `${pw}async function fetchPage(request, page = 1) {\n  return request.get('/items', { params: { page } });\n}\ntest('x', async ({ request }) => {\n  await fetchPage(request, 2);\n});`,
      'api',
    ],
    [
      'then callback naming a response page (T2)',
      `${pw}test('x', async ({ request }) => {\n  await request.get('/x').then((page) => page.json());\n});`,
      'api',
    ],
    [
      'positional page typed Page, handed to a page object (T2)',
      `${pw}export async function signIn(page: Page) {\n  await new LoginPage(page).open();\n}`,
      'ui_e2e',
    ],
    [
      'destructured page with a default, over several lines (T2)',
      `${pw}test('x', async ({\n  page = undefined,\n  request,\n}) => {\n  await request.get('/m');\n});`,
      'ui_e2e',
    ],
    [
      'helper destructuring a page option (#1988)',
      `${pw}async function list(request, { page = 1 } = {}) {\n  return request.get('/items', { params: { page } });\n}\ntest('x', async ({ request }) => {\n  await list(request, { page: 2 });\n});`,
      'api',
    ],
    [
      'arrow helper destructuring a page option (#1988)',
      `${pw}const list = async (request, { page = 1 }) => request.get('/i');\ntest('x', async ({ request }) => {\n  await list(request);\n});`,
      'api',
    ],
    [
      'fixture definition binding page beside use (#1988)',
      `${pw}export const test = base.extend({\n  acmePage: async ({ page }, use) => {\n    await use(new AcmePage(page));\n  },\n});`,
      'ui_e2e',
    ],
    [
      'untyped helper destructuring page in a file that drives the page',
      `${pw}export async function signIn({ page }) {\n  await page.goto('/');\n}`,
      'ui_e2e',
    ],
  ] as const)('%s', (_name, text, depth) => {
    expect(runnerDepths('a/x.spec.ts', text).depths).toEqual([depth]);
  });
});

describe('Playwright page fixture forms (N3)', () => {
  const pw = "import { test } from '@playwright/test';\n";
  it.each([
    [
      'fixture with a second testInfo parameter',
      `${pw}test('a', async ({ page }, testInfo) => {\n  testInfo.annotations.push({ type: 'x' });\n  await expect(page).toHaveTitle('ACME');\n});`,
      'ui_e2e',
    ],
    [
      'typed fixture destructure',
      `${pw}test('a', async ({ page }: { page: Page }) => {\n  await expect(page).toHaveTitle('ACME');\n});`,
      'ui_e2e',
    ],
    [
      'function-expression callback',
      `${pw}test('a', async function ({ page }) {\n  await expect(page).toHaveTitle('ACME');\n});`,
      'ui_e2e',
    ],
    [
      'page passed only to a page object',
      `${pw}test('a', async ({ page }, testInfo) => {\n  const p = new LoginPage(page);\n  await p.open(testInfo.title);\n});`,
      'ui_e2e',
    ],
    [
      'API test whose local variable is named page',
      `${pw}test('a', async ({ request }) => {\n  const page = await request.get('/members?page=2');\n  expect((await page.json()).items).toHaveLength(10);\n});`,
      'api',
    ],
  ] as const)('%s', (_name, text, depth) => {
    expect(runnerDepths('e2e/x.spec.ts', text).depths).toEqual([depth]);
  });
});

describe('isTestEvidence', () => {
  it.each([
    ['a/b.test.ts', true],
    ['a/b.spec.js', true],
    ['tests/test_x.py', true],
    ['.maestro/flow.yaml', true],
    ['maestro/flows/a.yml', true],
    ['api/x.postman_collection.json', true],
    ['k6/members.js', true],
    ['scripts/members.k6.ts', true],
    ['src/points.ts', false],
    ['docs/flow.yaml', false],
  ] as const)('%s is %s', (file, want) => {
    expect(isTestEvidence(file)).toBe(want);
  });
});

describe('familyOf (wired, wildcat D5)', () => {
  it.each([
    ['.maestro/login.yaml', 'appId: com.acme\n---\n- launchApp', 'maestro'],
    ['api/members.postman_collection.json', '{}', 'newman'],
    ['k6/members.js', "import http from 'k6/http';", 'k6'],
    ['e2e/d.spec.ts', "import { by } from 'detox';", 'device-js'],
    [
      'e2e/a.spec.ts',
      "import { test } from '@playwright/test';\ntest('a', async ({ page }) => {});",
      'playwright',
    ],
    [
      'e2e/b.spec.ts',
      "import { test } from '@playwright/test';\ntest('a', async ({ request }) => {\n  await request.get('/');\n});",
      'playwright',
    ],
    ['cypress/e2e/a.cy.ts', "cy.visit('/')", 'cypress'],
    ['src/a.test.ts', "import request from 'supertest';", 'js-unit'],
    ['tests/test_points.py', 'def test_x(): pass', 'pytest'],
    ['src/b.test.ts', '', 'js-unit'],
  ] as const)('%s is %s', (file, text, family) => {
    expect(familyOf(file, text)).toBe(family);
  });

  it('returns null when no runner rule matches', () => {
    expect(familyOf('src/points.ts', '')).toBeNull();
  });
});
