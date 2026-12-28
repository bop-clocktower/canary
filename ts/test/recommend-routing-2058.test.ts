/**
 * #2058 — `canary recommend` sent "fuzz the parser" and "smoke test …" prompts
 * to the `e2e_ui` / Playwright default because no classifier rule read them.
 * Two edges from #1952 ride along: "graph node" read as the language `node`,
 * and `write pytest tests` (no "unit") reported `test_type: api`.
 *
 * The registry has no fuzz category, but it has `property` (fast-check for
 * TS/JS, Hypothesis for Python), so fuzz prompts route there by language and
 * say why. A smoke test is routed by its subject; with no subject it is a
 * low-confidence guess that says so. Sibling of recommend-routing-1952.test.ts.
 */

import { describe, expect, it } from 'vitest';

import { TestClassifier } from '../src/core/classifier.js';
import { extractPromptLanguages } from '../src/core/prompt-languages.js';
import { invokeCanary } from './canary-cli-testkit.js';

describe('extractPromptLanguages reads `node` only as a language (#2058)', () => {
  it.each([
    ['walk each graph node in the tree', []],
    ['a node in the linked list', []],
    ['test the nodejs service', ['javascript']],
    ['a node.js script', ['javascript']],
    ['write a node test for the cli', ['javascript']],
    ['run it under node:test', ['javascript']],
  ])('%j → %j', (prompt, langs) => {
    expect(extractPromptLanguages(prompt)).toEqual(langs);
  });
});

interface Row {
  prompt: string;
  test_type: string;
  framework: string;
}

// Each of these came back wrong before #2058.
const FIXED: Row[] = [
  // The issue's exact prompt.
  { prompt: 'fuzz the parser', test_type: 'property', framework: 'fast-check' },
  {
    prompt: 'fuzz the python parser',
    test_type: 'property',
    framework: 'hypothesis',
  },
  {
    prompt: 'write a fuzz test for the typescript tokenizer',
    test_type: 'property',
    framework: 'fast-check',
  },
  {
    prompt: 'fuzzing the json decoder in python',
    test_type: 'property',
    framework: 'hypothesis',
  },
  {
    prompt: 'smoke test the orders HTTP service',
    test_type: 'api',
    framework: 'playwright',
  },
  {
    prompt: 'smoke test the python HTTP service',
    test_type: 'api',
    framework: 'pytest',
  },
  {
    prompt: 'smoke tests for the backend service after deploy',
    test_type: 'api',
    framework: 'playwright',
  },
  { prompt: 'write pytest tests', test_type: 'unit', framework: 'pytest' },
  {
    prompt: 'pytest tests for the slugify helper',
    test_type: 'unit',
    framework: 'pytest',
  },
  {
    prompt: 'unit test the graph node class in python',
    test_type: 'unit',
    framework: 'pytest',
  },
];

// Routings that were already right and must stay right.
const CONTROLS: Row[] = [
  {
    prompt: 'smoke test the checkout page in the browser',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
  {
    prompt: 'smoke test the settings UI',
    test_type: 'e2e_ui',
    framework: 'playwright',
  },
  {
    prompt: 'smoke test the health check endpoint',
    test_type: 'api',
    framework: 'playwright',
  },
  {
    prompt: 'pytest tests for the orders api',
    test_type: 'api',
    framework: 'pytest',
  },
  {
    prompt: 'pytest tests for GET /orders',
    test_type: 'api',
    framework: 'pytest',
  },
  { prompt: 'write pytest unit tests', test_type: 'unit', framework: 'pytest' },
  {
    prompt: 'property-based testing of the parser',
    test_type: 'property',
    framework: 'fast-check',
  },
  {
    prompt: 'no fuzzing, unit test the python parser',
    test_type: 'unit',
    framework: 'pytest',
  },
  // "fuzzy" is not "fuzz".
  {
    prompt: 'unit test the fuzzy search React component',
    test_type: 'frontend_unit',
    framework: 'vitest',
  },
];

async function recommend(prompt: string): Promise<Record<string, unknown>> {
  const res = await invokeCanary(['recommend', prompt, '--json']);
  expect(res.code).toBe(0);
  return JSON.parse(res.stdout) as Record<string, unknown>;
}

describe('recommend routes fuzz and smoke prompts (#2058)', () => {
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

  it('says no fuzz framework is registered when it routes fuzz to property', async () => {
    const payload = await recommend('fuzz the parser');
    const reasoning = payload['reasoning'] as string[];
    expect(reasoning[0]).toMatch(/no fuzz framework is registered/);
  });

  it('says a bare smoke test needs a subject', async () => {
    const payload = await recommend('smoke test');
    expect(payload['test_type']).toBe('e2e_ui');
    const reasoning = payload['reasoning'] as string[];
    expect(reasoning[0]).toMatch(/smoke test names no subject/);
  });
});

describe('classifier confidence for fuzz and smoke (#2058)', () => {
  const classify = (p: string) => new TestClassifier().classify(p);

  it('a bare smoke test is below the 0.5 fall-through default', () => {
    const r = classify('smoke test');
    expect(r.confidence).toBeLessThan(0.5);
    expect(r.reason).toMatch(/HTTP service or a UI/);
  });

  it('a smoke test with a subject is confident and carries no caveat', () => {
    const r = classify('smoke test the orders HTTP service');
    expect(r).toEqual({
      intent: 'generate_tests',
      test_type: 'api',
      confidence: 0.8,
    });
  });

  it('a fuzz prompt is property at a reduced confidence', () => {
    const r = classify('fuzz the parser');
    expect(r.test_type).toBe('property');
    expect(r.confidence).toBeLessThan(0.88);
    expect(r.reason).toMatch(/property-based/);
  });
});
