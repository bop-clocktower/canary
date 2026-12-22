/**
 * Heuristic failure categorisation for run-history rows (#1125).
 *
 * A rule-for-rule port of canary-fail-fast's `scripts/failures.mjs`, the one
 * categoriser canary ships, so `failure_category` means the same thing in the
 * store as in the fail-fast digest. The skill script is self-contained and
 * cannot be imported by the engine; `ts/test/enrich-failure-category.test.ts`
 * pins the two copies together. Change both, or neither.
 *
 * Order matters: the most distinctive signals are checked first, so a status
 * code quoted inside a schema error does not read as `server`.
 */

export const FAILURE_CATEGORIES = [
  'schema',
  'auth',
  'server',
  'client',
  'timeout',
  'network',
  'other',
] as const;

type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

// [category, pattern] in match-priority order (not display order).
// Case-insensitive, no `g` flag, so `test` is stateless.
const RULES: ReadonlyArray<readonly [FailureCategory, RegExp]> = [
  [
    'schema',
    /ZodError|invalid[_ ]type|unrecognized key|expected .+ received|at path "|\bzod\b/i,
  ],
  [
    'auth',
    /\b401\b|unauthorized|\b403\b|forbidden|invalid(?: auth)? token|token expired/i,
  ],
  ['timeout', /timeout|timed out|etimedout|deadline exceeded/i],
  [
    'network',
    /econnrefused|enotfound|econnreset|socket hang up|getaddrinfo|network request failed/i,
  ],
  [
    'server',
    /\b5\d{2}\b|internal server error|bad gateway|service unavailable|gateway timeout/i,
  ],
  [
    'client',
    /\b4(?:0[045-9]|1\d|2\d)\b|bad request|not found|unprocessable|conflict/i,
  ],
];

// A JS stack frame line: indentation, then `at `. Frames name runner internals
// that say nothing about why a test failed: every vitest stack passes through
// `runWithTimeout`, which read as `timeout` (#1947). They are dropped before
// matching; the message, a Playwright call log and any `Caused by:` line stay.
const STACK_FRAME = /^[ \t]+at .*$/gm;

// Python tracebacks quote function names and source lines, so a plain assert
// in `fetch_with_timeout`, or under `timeout=self.timeout`, read as `timeout`
// (#2048). Measured on pytest 9 JUnit output: pytest's own tracebacks (the
// default) mark the lines that carry the exception with `E   `, so when any is
// present only those lines are read. Otherwise a CPython frame, `File "...",
// line N, in ...`, is dropped with the deeper-indented source and caret lines
// under it; the unindented exception lines stay. Either way pytest's ` +  where`
// introspection lines go: they quote source expressions, not the exception.
const PYTEST_E_LINE = /^E {3}/;
const PYTEST_INTROSPECTION = /^E? +\+ {2,}(?:where|and)\b/;
const PYTHON_FRAME = /^[ \t]*File "[^"\n]*", line \d+, in /;

function withoutPythonFrames(lines: string[]): string[] {
  if (lines.some((l) => PYTEST_E_LINE.test(l))) {
    return lines.filter(
      (l) => /^E(?: |$)/.test(l) && !PYTEST_INTROSPECTION.test(l),
    );
  }
  const kept: string[] = [];
  let frameDepth = -1; // indentation of the open frame line; -1 when none
  for (const line of lines) {
    const depth = line.length - line.trimStart().length;
    if (frameDepth >= 0 && depth > frameDepth) continue; // its source, carets
    frameDepth = PYTHON_FRAME.test(line) ? depth : -1;
    if (frameDepth < 0 && !PYTEST_INTROSPECTION.test(line)) kept.push(line);
  }
  return kept;
}

/** The category of a failure message; `other` when nothing matches. */
export function categorizeFailure(
  error: string | null | undefined,
): FailureCategory {
  if (!error) return 'other';
  const lines = error.replace(STACK_FRAME, '').split('\n');
  const message = withoutPythonFrames(lines).join('\n');
  for (const [category, pattern] of RULES) {
    if (pattern.test(message)) return category;
  }
  return 'other';
}
