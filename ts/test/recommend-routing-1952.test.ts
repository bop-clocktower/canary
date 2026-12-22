/**
 * #1952 — `canary recommend --json` must honor both the test LEVEL a prompt
 * names (unit / integration / e2e / performance / api) and the LANGUAGE it
 * names (python → pytest, typescript/javascript → vitest, a browser → playwright).
 *
 * "unit test a python function" used to fall through every classifier rule to
 * the `e2e_ui` default and come back as Playwright. harness reads this payload
 * through `canary_recommend_framework`, so the misroute sent harness users to
 * the wrong framework. Driven through the real CLI so the classifier, the
 * prompt-language filter and the recommender are exercised together.
 */

import { describe, expect, it } from 'vitest';

import { extractPromptLanguages } from '../src/core/prompt-languages.js';
import { invokeCanary } from './canary-cli-testkit.js';

describe('extractPromptLanguages', () => {
  it.each([
    ['unit test a python function', ['python']],
    ['a ts helper and a node.js script', ['typescript', 'javascript']],
    // "ts" must not fire inside "tests", nor "js" inside "json".
    ['write tests for the json parser', []],
    ['', []],
  ])('%j → %j', (prompt, langs) => {
    expect(extractPromptLanguages(prompt)).toEqual(langs);
  });
});

interface Row {
  prompt: string;
  test_type: string;
  framework: string;
}

// The bug: language and level words were ignored.
const FIXED: Row[] = [
  // The issue's exact prompt.
  {
    prompt: 'unit test a python function',
    test_type: 'unit',
    framework: 'pytest',
  },
  { prompt: 'write pytest unit tests', test_type: 'unit', framework: 'pytest' },
  {
    prompt: 'port these unittest cases for the parser',
    test_type: 'unit',
    framework: 'pytest',
  },
  {
    prompt: 'unit tests for a typescript helper',
    test_type: 'unit',
    framework: 'vitest',
  },
  {
    prompt: 'unit test this javascript function',
    test_type: 'unit',
    framework: 'vitest',
  },
  {
    prompt: 'test a python function',
    test_type: 'unit',
    framework: 'pytest',
  },
  {
    prompt: 'api test for the orders service in python',
    test_type: 'api',
    framework: 'pytest',
  },
  {
    prompt: 'e2e browser test for the settings page',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
];

// Routings that were already right and must stay right.
const CONTROLS: Row[] = [
  {
    prompt: 'write playwright e2e tests',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
  {
    prompt: 'test the login flow end to end',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
  {
    prompt: 'vitest unit test for validateEmail',
    test_type: 'frontend_unit',
    framework: 'vitest',
  },
  {
    prompt: 'unit test the React component',
    test_type: 'frontend_unit',
    framework: 'vitest',
  },
  {
    prompt: 'load test the checkout with k6',
    test_type: 'performance',
    framework: 'k6',
  },
  {
    prompt: 'test the performance under heavy traffic',
    test_type: 'performance',
    framework: 'k6',
  },
  {
    prompt: 'GET /users returns the user list',
    test_type: 'api',
    framework: 'playwright',
  },
  {
    prompt: 'integration test for the payments module',
    test_type: 'integration',
    framework: 'testcontainers',
  },
  {
    prompt: 'no unit test, an e2e browser check of checkout',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
];

async function recommend(prompt: string): Promise<Record<string, unknown>> {
  const res = await invokeCanary(['recommend', prompt, '--json']);
  expect(res.code).toBe(0);
  return JSON.parse(res.stdout) as Record<string, unknown>;
}

describe('recommend routes by level and language (#1952)', () => {
  it.each([...FIXED, ...CONTROLS])(
    '$prompt → $test_type / $framework',
    async (row) => {
      const payload = await recommend(row.prompt);
      expect({
        test_type: payload['test_type'],
        framework: payload['framework'],
      }).toEqual({ test_type: row.test_type, framework: row.framework });
    },
  );

  it('keeps the JSON contract: same keys, a python file extension', async () => {
    const payload = await recommend('unit test a python function');
    expect(Object.keys(payload).sort()).toEqual(
      [
        'alternatives',
        'ci_flags',
        'execution_command',
        'file_extension',
        'framework',
        'reasoning',
        'status',
        'test_type',
      ].sort(),
    );
    expect(payload['file_extension']).toBe('py');
    expect(payload['execution_command']).toBe('pytest {file}');
  });
});
