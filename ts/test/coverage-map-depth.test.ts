import { describe, expect, it } from 'vitest';

import {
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
