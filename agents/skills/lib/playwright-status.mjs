// playwright-status -- what a Playwright test of unknown status counts as, and
// the text for a run in which no test executed. Shared by canary-fail-fast and
// canary-test-reporter, which used to answer both questions differently for the
// same results file (#2074).
//
// The rule: a test of unknown status did not execute, as far as anyone can
// tell, so it is neither a pass nor a failure. Real results beside it decide
// the run; a run with nothing else abstains (ADR 0009).

const DASH = '\u2014'; // em dash

// #508 convention line (the same wording as ts/src/core/gate-result.ts and
// the other skill CLIs).
export const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

/** An attempt that failed: by its status, or by its error when it has none. */
function attemptFailed(attempt) {
  if (!attempt?.status)
    return Boolean(attempt?.error || attempt?.errors?.length);
  return attempt.status === 'failed' || attempt.status === 'timedOut';
}

/**
 * The status to read a test by: its own, or `unknown` when it has none. An
 * attempt that failed proves the test ran, so it is never hidden behind a
 * missing status: that test reads as `unexpected`.
 *
 * @param {unknown} status the test's raw `status`
 * @param {unknown} attempts the test's raw `results`
 */
export function testStatus(status, attempts) {
  if (status && status !== 'unknown') return status;
  const failed = Array.isArray(attempts) && attempts.some(attemptFailed);
  return failed ? 'unexpected' : 'unknown';
}

/** Why no test executed, given how many were listed and how many unknown. */
function whyNothingRan(total, unknown) {
  if (total === 0) return 'the results file lists no test';
  const every = 'every test in the results file';
  if (unknown === 0) return `${every} was skipped`;
  if (unknown === total) return `${every} has unknown status`;
  return `${every} was skipped or has unknown status`;
}

/**
 * The collapsed denominator (tests executed out of tests listed) and why it
 * collapsed (#1934).
 *
 * @param {{total: number, unknown?: number}} counts
 */
export function nothingRan({ total, unknown = 0 }) {
  return (
    `0 of ${total} test${total === 1 ? '' : 's'} executed ` +
    `${DASH} ${whyNothingRan(total, unknown)}`
  );
}
