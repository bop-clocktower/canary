/**
 * Test Classifier — rule-based intent/test-type detection from a prompt.
 *
 * Confidence values are hand-picked heuristic priors (ordinal signal strength),
 * NOT calibrated probabilities. `TestClassifier` is a domain class name, not a
 * test suite.
 */

import { extractPromptLanguages } from './prompt-languages.js';
import { matchesAny, matchesUnnegated } from './prompt-negation.js';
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
  /** Why a hedged pick is hedged; absent on a confident one (#2058). */
  reason?: string;
}

/** The lowercase framework name explicitly named in the prompt, if any. */
export function extractFrameworkHint(prompt: string): string | null {
  const m = FRAMEWORK_HINT_RE.exec(prompt);
  return m ? m[1]!.toLowerCase() : null;
}

function result(
  testType: TestShape,
  confidence: number,
  reason?: string,
): ClassificationResult {
  const r = { intent: 'generate_tests', test_type: testType, confidence };
  return reason === undefined ? r : { ...r, reason };
}

// Global (for matchAll), so never call .test() on these: lastIndex is shared.
// "fuzzy" is not "fuzz".
const FUZZ_RE = /\bfuzz(ing|ers?|ed)?\b/g;
const SMOKE_RE = /\bsmoke(-?test(s|ing)?)?\b/g;
// What a smoke test is OF decides its type (#2058). Word-bounded, so "ui" does
// not fire inside "build" nor "rest" inside "interest".
const UI_SUBJECT_RE =
  /\b(ui|browser|pages?|frontend|website|web ?app|site|screens?|login|checkout|e2e)\b/g;
const HTTP_SUBJECT_RE =
  /\b(apis?|endpoints?|https?|rest|graphql|grpc|(micro)?services?|servers?|backend|health ?checks?|requests?)\b/g;

const FUZZ_REASON =
  'fuzz prompt: no fuzz framework is registered, so this routes to ' +
  'property-based testing (fast-check, Hypothesis)';
const SMOKE_REASON =
  'smoke test names no subject: guessed a browser smoke test; name an ' +
  'HTTP service or a UI for a confident pick';

const namesHttp = (prompt: string, lower: string): boolean =>
  HTTP_VERB_RE.test(prompt) || matchesUnnegated(lower, HTTP_SUBJECT_RE);

const FRONTEND_KEYWORDS = ['component', 'react', 'frontend'];

// "unit test" names a LEVEL; it outranks subject words like "api" (#1952).
const UNIT_KEYWORDS = ['unit test', 'unit-test', 'unittest'];

// Hints that are their language's unit runner but whose hint type is not a unit
// shape: "pytest unit tests" is unit, not api. vitest already maps to a unit.
// With no HTTP words at all ("write pytest tests") they are unit too (#2058).
const UNIT_CAPABLE_HINTS: ReadonlySet<string> = new Set(['pytest']);

// [keywords, testType, confidence]: fallbacks after the hint and HTTP rules.
const TRAILING_RULES: ReadonlyArray<
  readonly [readonly string[], TestShape, number]
> = [
  [['api', 'endpoint', 'request'], 'api', 0.85],
  [FRONTEND_KEYWORDS, 'frontend_unit', 0.9],
  [['login', 'checkout', 'user flow'], 'e2e_ui', 0.8],
  [['e2e', 'end to end', 'end-to-end', 'browser'], 'e2e_ui', 0.8],
];

// A rule answers or passes (null); RULES is ordered, first match wins (#1952).
type Rule = (prompt: string, lower: string) => ClassificationResult | null;

const keywordRule =
  (words: readonly string[], type: TestShape, confidence: number): Rule =>
  (_, lower) =>
    matchesAny(lower, words) ? result(type, confidence) : null;

const isUnit = (lower: string): boolean => matchesAny(lower, UNIT_KEYWORDS);

const unitLevelHint = (name: string, prompt: string, lower: string): boolean =>
  UNIT_CAPABLE_HINTS.has(name) && (isUnit(lower) || !namesHttp(prompt, lower));

const hintRule: Rule = (prompt, lower) => {
  const name = extractFrameworkHint(prompt);
  if (name === null) return null;
  if (unitLevelHint(name, prompt, lower)) return result('unit', 0.95);
  return result(HINT_TYPE.get(name)!, 0.95);
};

const unitRule: Rule = (_, lower) => {
  if (!isUnit(lower)) return null;
  const frontend = matchesAny(lower, FRONTEND_KEYWORDS);
  return result(frontend ? 'frontend_unit' : 'unit', 0.9);
};

// The registry has no fuzz category but has `property`, the nearest match; the
// language filter then picks fast-check or Hypothesis. Hedged, and says so.
const fuzzRule: Rule = (_, lower) =>
  matchesUnnegated(lower, FUZZ_RE)
    ? result('property', 0.75, FUZZ_REASON)
    : null;

// A smoke test is a level, not a type: its subject decides. UI words win a tie.
const smokeRule: Rule = (prompt, lower) => {
  if (!matchesUnnegated(lower, SMOKE_RE)) return null;
  if (matchesUnnegated(lower, UI_SUBJECT_RE)) return result('e2e_ui', 0.8);
  if (namesHttp(prompt, lower)) return result('api', 0.8);
  return result('e2e_ui', 0.4, SMOKE_REASON);
};

const RULES: readonly Rule[] = [
  keywordRule(['performance', 'load test', 'stress test'], 'performance', 0.95),
  ...CATEGORY_KEYWORDS.map(([type, words]) => keywordRule(words, type, 0.88)),
  fuzzRule,
  hintRule,
  unitRule,
  (prompt) => (HTTP_VERB_PATH_RE.test(prompt) ? result('api', 0.95) : null),
  (prompt) => (HTTP_VERB_RE.test(prompt) ? result('api', 0.85) : null),
  smokeRule,
  ...TRAILING_RULES.map(([words, type, conf]) =>
    keywordRule(words, type, conf),
  ),
  // Only a language named ("test a python function"): code-level (#1952).
  (prompt) =>
    extractPromptLanguages(prompt).length > 0 ? result('unit', 0.6) : null,
];

export class TestClassifier {
  classify(prompt: string): ClassificationResult {
    const lower = prompt.toLowerCase();
    for (const rule of RULES) {
      const hit = rule(prompt, lower);
      if (hit !== null) return hit;
    }
    return result('e2e_ui', 0.5);
  }
}
