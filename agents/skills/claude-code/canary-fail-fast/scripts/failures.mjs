// failures -- heuristic failure categorization (self-contained, pure). Ported
// behavior-for-behavior from the Python original.
//
// Order matters -- the most distinctive signals are checked first so 4xx/5xx
// status-code patterns don't swallow schema errors that happen to mention a
// status code in a response preview.

export const FAILURE_CATEGORIES = [
  'schema',
  'auth',
  'server',
  'client',
  'timeout',
  'network',
  'other',
];

// [category, pattern] pairs in match-priority order (distinct from the display
// order in FAILURE_CATEGORIES). Patterns are case-insensitive and stateless
// (no `g` flag), mirroring Python's re.search with re.IGNORECASE.
//
// Intentional deviation (exotic input only): the `\b` word boundaries use
// JavaScript's ASCII-only word-character definition, whereas Python's `re` is
// Unicode-aware by default. An accented/non-ASCII letter glued directly to a
// status code (a "u"-with-umlaut immediately before `401`, say) can therefore
// categorize differently than the Python original. This is negligible for real
// Playwright error messages, which are
// ASCII around status codes; documented so the behavior reads as deliberate.
const RULES = [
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

function withoutPythonFrames(lines) {
  if (lines.some((l) => PYTEST_E_LINE.test(l))) {
    return lines.filter(
      (l) => /^E(?: |$)/.test(l) && !PYTEST_INTROSPECTION.test(l),
    );
  }
  const kept = [];
  let frameDepth = -1; // indentation of the open frame line; -1 when none
  for (const line of lines) {
    const depth = line.length - line.trimStart().length;
    if (frameDepth >= 0 && depth > frameDepth) continue; // its source, carets
    frameDepth = PYTHON_FRAME.test(line) ? depth : -1;
    if (frameDepth < 0 && !PYTEST_INTROSPECTION.test(line)) kept.push(line);
  }
  return kept;
}

/** Return the category of a failure error message ('other' when unknown). */
export function categorizeFailure(error) {
  if (!error) return 'other';
  const lines = error.replace(STACK_FRAME, '').split('\n');
  const message = withoutPythonFrames(lines).join('\n');
  for (const [category, pattern] of RULES) {
    if (pattern.test(message)) return category;
  }
  return 'other';
}
