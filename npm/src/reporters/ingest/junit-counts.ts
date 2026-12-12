// Ingest reporter: a rolled-up JUnit testcase's own count properties -> one
// `counts` note for TestTracker (#1864). A leaf beside junit.ts, which reads
// the properties; this module only judges and words them.

/** The note a counted testcase is sent with. */
export interface CountsNote {
  type: 'counts';
  description: string;
}

const WHOLE = /^\d+$/;

/** A count property, `canary.count.<key>` before the bare `<key>`; undefined unless a whole number. */
function countOf(props: Map<string, string>, key: string): number | undefined {
  const raw = (props.get(`canary.count.${key}`) ?? props.get(key))?.trim();
  return raw !== undefined && WHOLE.test(raw) ? Number(raw) : undefined;
}

/**
 * A rolled-up testcase's counts as one note (#1864): `312 tests: 300 passed,
 * 2 failed, 10 skipped (1 parked)`. `total` is required, since a row that
 * stands for many tests must say how many; a count that is not a whole number
 * is left out rather than guessed. Parked tests are a subset of the skipped.
 */
export function countsOf(
  props: Map<string, string>,
): { annotations?: CountsNote[] } {
  const total = countOf(props, 'total');
  if (total === undefined) return {};
  const [passed, failed, skipped, parked] = [
    'passed',
    'failed',
    'skipped',
    'parked',
  ].map((k) => countOf(props, k));
  const parts = [
    passed !== undefined && `${passed} passed`,
    failed !== undefined && `${failed} failed`,
    skipped !== undefined &&
      `${skipped} skipped${parked !== undefined ? ` (${parked} parked)` : ''}`,
    skipped === undefined && parked !== undefined && `${parked} parked`,
  ].filter((p): p is string => Boolean(p));
  const head = `${total} test${total === 1 ? '' : 's'}`;
  return {
    annotations: [
      {
        type: 'counts',
        description: parts.length ? `${head}: ${parts.join(', ')}` : head,
      },
    ],
  };
}
