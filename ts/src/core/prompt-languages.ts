/**
 * The languages a recommend prompt names (#1952).
 *
 * "unit test a python function" used to come back as Playwright because no
 * rule read the language word. The classifier uses this to route a bare
 * language prompt to `unit`, and `canary recommend` passes it to the
 * recommender as `detected_languages`, so pytest outranks vitest for Python.
 */

// Word-bounded, so "ts" does not fire inside "tests" or "js" inside "json".
// `unittest` is Python's stdlib runner, so it names Python.
// A bare `node` is usually prose ("graph node", "a node in the list"), so it
// names JavaScript only as node.js / nodejs / node:test, or when a runtime word
// follows it ("node test", "node script") (#2058).
const LANGUAGE_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(python|unittest)\b/, 'python'],
  [/\b(typescript|ts)\b/, 'typescript'],
  [
    /\b(javascript|js)\b|\bnode(\.?js\b|:test\b|\s+(tests?|scripts?|apps?|modules?|projects?|runtime|code)\b)/,
    'javascript',
  ],
];

/** The registry languages a prompt names, in a fixed order; may be empty. */
export function extractPromptLanguages(prompt: string): string[] {
  const lower = prompt.toLowerCase();
  return LANGUAGE_WORDS.filter(([re]) => re.test(lower)).map(([, l]) => l);
}
