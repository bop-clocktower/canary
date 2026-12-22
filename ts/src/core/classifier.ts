/**
 * Test Classifier — rule-based intent/test-type detection from a prompt.
 *
 * Confidence values are hand-picked heuristic priors (ordinal signal strength),
 * NOT calibrated probabilities. `TestClassifier` is a domain class name, not a
 * test suite.
 */

import type { TestShape } from './test-shapes.js';

// HTTP verb + slash-prefixed path: "GET /users", "POST /items/{id}".
const HTTP_VERB_PATH_RE = /\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\//i;
// Bare uppercase HTTP verb (case-sensitive, to avoid English-word false hits).
const HTTP_VERB_RE = /\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/;

// Explicit framework name → implied test_type. Order matters: the alternation
// is tried leftmost-first at the earliest match position (as in Python).
const FRAMEWORK_HINTS: ReadonlyArray<readonly [string, TestShape]> = [
  ['playwright', 'e2e_ui'],
  ['cypress', 'e2e_ui'],
  ['vitest', 'frontend_unit'],
  ['jest', 'frontend_unit'],
  ['pytest', 'api'],
  ['phpunit', 'api'],
  ['hurl', 'api'],
  ['k6', 'performance'],
  ['axe', 'accessibility'],
  ['axe-core', 'accessibility'],
  ['pa11y', 'accessibility'],
  ['zap', 'security'],
  ['backstopjs', 'visual'],
  ['percy', 'visual'],
  ['pact', 'contract'],
  ['schemathesis', 'contract'],
  ['chaos-toolkit', 'chaos'],
  ['faker', 'synthetic_data'],
  ['sdv', 'synthetic_data'],
  ['opentelemetry', 'observability'],
  ['maestro', 'mobile'],
  ['appium', 'mobile'],
  ['wdio', 'mobile'],
  ['webdriverio', 'mobile'],
  ['locust', 'load'],
  ['gatling', 'load'],
  ['stryker', 'mutation'],
  ['mutmut', 'mutation'],
  ['semgrep', 'static_analysis'],
  ['testcontainers', 'integration'],
  ['fast-check', 'property'],
  ['fastcheck', 'property'],
  ['hypothesis', 'property'],
  ['promptfoo', 'llm_eval'],
];

const HINT_TYPE = new Map(FRAMEWORK_HINTS);

// Specialized categories keyed by high-specificity phrases; first match wins.
const CATEGORY_KEYWORDS: ReadonlyArray<
  readonly [TestShape, readonly string[]]
> = [
  ['accessibility', ['accessibility', 'a11y', 'wcag', 'screen reader']],
  [
    'security',
    [
      'security test',
      'pentest',
      'penetration test',
      'vulnerability scan',
      'owasp',
      'dast',
      'sast',
    ],
  ],
  [
    'visual',
    [
      'visual regression',
      'visual test',
      'screenshot test',
      'snapshot test',
      'pixel diff',
    ],
  ],
  [
    'contract',
    [
      'contract test',
      'consumer-driven contract',
      'pact test',
      'openapi contract',
      'schema contract',
    ],
  ],
  [
    'chaos',
    ['chaos engineering', 'chaos test', 'fault injection', 'resilience test'],
  ],
  [
    'synthetic_data',
    ['synthetic data', 'fake data', 'test data generation', 'data generation'],
  ],
  [
    'observability',
    [
      'observability',
      'telemetry',
      'distributed tracing',
      'instrumentation test',
    ],
  ],
  [
    'mobile',
    [
      'mobile test',
      'android test',
      'ios test',
      'react native test',
      'mobile app test',
    ],
  ],
  ['mutation', ['mutation test', 'mutation testing', 'mutation score']],
  [
    'static_analysis',
    ['static analysis', 'lint rule', 'code smell', 'sonarqube'],
  ],
  ['load', ['soak test', 'spike test', 'concurrent users', 'load profile']],
  [
    'integration',
    ['integration test', 'integration testing', 'end-to-end integration'],
  ],
  [
    'property',
    [
      'property-based',
      'property based',
      'property test',
      'invariant test',
      'quickcheck',
      'generative test',
    ],
  ],
  [
    'llm_eval',
    [
      'llm eval',
      'llm evaluation',
      'prompt regression',
      'prompt eval',
      'llm behavior',
      'llm regression',
    ],
  ],
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FRAMEWORK_HINT_RE = new RegExp(
  '\\b(' + FRAMEWORK_HINTS.map(([k]) => escapeRe(k)).join('|') + ')\\b',
  'i',
);

export interface ClassificationResult {
  intent: string;
  test_type: string;
  confidence: number;
}

/** The lowercase framework name explicitly named in the prompt, if any. */
export function extractFrameworkHint(prompt: string): string | null {
  const m = FRAMEWORK_HINT_RE.exec(prompt);
  return m ? m[1]!.toLowerCase() : null;
}

function result(testType: TestShape, confidence: number): ClassificationResult {
  return { intent: 'generate_tests', test_type: testType, confidence };
}

// Words that turn a following phrase into an exclusion ("no snapshot test").
// Deliberately a short, closed list of the forms that actually appear in test
// prompts — this is a guard against one substring-matching failure mode, not
// general negation parsing.
const NEGATION_CUES: ReadonlySet<string> = new Set([
  'no',
  'not',
  'without',
  'avoid',
  'never',
  "don't",
  'dont',
]);

// How many words before a match may carry the negation. Three covers
// "never use a snapshot test" without reaching back into an unrelated clause.
const NEGATION_WINDOW = 3;

/**
 * Is the occurrence at `index` preceded by a negation cue?
 *
 * Only the current clause is considered — a cue on the far side of sentence
 * punctuation ("No. We decided to add a snapshot test") does not negate.
 */
function isNegatedAt(haystack: string, index: number): boolean {
  const clause =
    haystack
      .slice(0, index)
      .split(/[.!?;\n]/)
      .pop() ?? '';
  const words = clause.match(/[a-z']+/g) ?? [];
  return words.slice(-NEGATION_WINDOW).some((word) => NEGATION_CUES.has(word));
}

/** True when `needle` occurs in `haystack` at least once un-negated. */
function includesUnnegated(haystack: string, needle: string): boolean {
  for (
    let i = haystack.indexOf(needle);
    i !== -1;
    i = haystack.indexOf(needle, i + 1)
  ) {
    if (!isNegatedAt(haystack, i)) return true;
  }
  return false;
}

function matchesAny(haystack: string, needles: readonly string[]): boolean {
  return needles.some((n) => includesUnnegated(haystack, n));
}

const PERFORMANCE_KEYWORDS = ['performance', 'load test', 'stress test'];

const FRONTEND_KEYWORDS = ['component', 'react', 'frontend'];

// "unit test" names a LEVEL; it outranks subject words like "api" (#1952).
const UNIT_KEYWORDS = ['unit test', 'unit-test', 'unittest'];

// Hints that are their language's unit runner but whose hint type is not a unit
// shape: "pytest unit tests" is unit, not api. vitest already maps to a unit.
const UNIT_CAPABLE_HINTS: ReadonlySet<string> = new Set(['pytest']);

// Prompt language words → registry `languages` (#1952); `unittest` is Python's
// stdlib runner. Word-bounded, so "ts" does not fire inside "tests".
const LANGUAGE_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(python|unittest)\b/, 'python'],
  [/\b(typescript|ts)\b/, 'typescript'],
  [/\b(javascript|js|node(\.js)?)\b/, 'javascript'],
];

/** The registry languages a prompt names, in a fixed order; may be empty. */
export function extractPromptLanguages(prompt: string): string[] {
  const lower = prompt.toLowerCase();
  return LANGUAGE_WORDS.filter(([re]) => re.test(lower)).map(([, l]) => l);
}

// [keywords, testType, confidence] — the generic fallbacks checked after the
// framework-hint and HTTP-signal rules; first match wins.
const TRAILING_RULES: ReadonlyArray<
  readonly [readonly string[], TestShape, number]
> = [
  [['api', 'endpoint', 'request'], 'api', 0.85],
  [FRONTEND_KEYWORDS, 'frontend_unit', 0.9],
  [['login', 'checkout', 'user flow'], 'e2e_ui', 0.8],
  [['e2e', 'end to end', 'end-to-end', 'browser'], 'e2e_ui', 0.8],
];

export class TestClassifier {
  classify(prompt: string): ClassificationResult {
    const lower = prompt.toLowerCase();

    if (matchesAny(lower, PERFORMANCE_KEYWORDS))
      return result('performance', 0.95);

    for (const [testType, keywords] of CATEGORY_KEYWORDS) {
      if (matchesAny(lower, keywords)) return result(testType, 0.88);
    }

    const isUnit = matchesAny(lower, UNIT_KEYWORDS);
    const hint = FRAMEWORK_HINT_RE.exec(prompt);
    if (hint) {
      const name = hint[1]!.toLowerCase();
      if (isUnit && UNIT_CAPABLE_HINTS.has(name)) return result('unit', 0.95);
      return result(HINT_TYPE.get(name)!, 0.95);
    }
    if (isUnit) {
      const frontend = matchesAny(lower, FRONTEND_KEYWORDS);
      return result(frontend ? 'frontend_unit' : 'unit', 0.9);
    }

    if (HTTP_VERB_PATH_RE.test(prompt)) return result('api', 0.95);
    if (HTTP_VERB_RE.test(prompt)) return result('api', 0.85);

    for (const [keywords, testType, confidence] of TRAILING_RULES) {
      if (matchesAny(lower, keywords)) return result(testType, confidence);
    }
    // Only a language named ("test a python function"): code-level (#1952).
    if (extractPromptLanguages(prompt).length > 0) return result('unit', 0.6);
    return result('e2e_ui', 0.5);
  }
}
