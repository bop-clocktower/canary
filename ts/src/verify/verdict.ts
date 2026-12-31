/** Which journeys a run proved. Only a live pass proves one. */
import type { PlannedJourney } from './plan.js';
import type { TestRow } from './report.js';

export type Verdict = 'proved' | 'failed' | 'not-proved';

const KINDS = [
  'live',
  'fake-backend',
  'mocked',
  'disputed',
  'unlabelled',
] as const;
/** What a pass is worth. `disputed`: labelled live, but the file has a mock. */
export type PassKind = (typeof KINDS)[number];

export interface JourneyResult {
  planned: PlannedJourney;
  verdict: Verdict;
  passed: Record<PassKind, number>;
  retried: number;
  failed: TestRow[];
  skipped: TestRow[];
  /** Test files that were asked for and gave no result. */
  noResult: string[];
}

export interface OtherFile {
  file: string;
  tests: number;
  failed: number;
}

const kindOf = (r: TestRow): PassKind =>
  r.disputed ? 'disputed' : (r.ranAgainst ?? 'unlabelled');

export function judge(
  planned: PlannedJourney,
  rows: readonly TestRow[],
  timedOut: boolean,
): JourneyResult {
  const own = rows.filter((r) => planned.tests.includes(r.file));
  const passes = own.filter((r) => r.outcome === 'pass');
  const count = (kind: PassKind): number =>
    passes.filter((r) => kindOf(r) === kind).length;
  const result = {
    planned,
    passed: {
      live: count('live'),
      'fake-backend': count('fake-backend'),
      mocked: count('mocked'),
      disputed: count('disputed'),
      unlabelled: count('unlabelled'),
    },
    retried: passes.filter((r) => r.retried).length,
    failed: own.filter((r) => r.outcome === 'fail' || r.outcome === 'blocked'),
    skipped: own.filter((r) => r.outcome === 'skipped'),
    noResult: planned.tests.filter((t) => !own.some((r) => r.file === t)),
  };
  return { ...result, verdict: verdictOf(result, timedOut) };
}

function verdictOf(
  { passed, failed }: Omit<JourneyResult, 'verdict'>,
  timedOut: boolean,
): Verdict {
  if (failed.length > 0) return 'failed';
  // A report can leave out the tests a stopped run never reached.
  return passed.live > 0 && !timedOut ? 'proved' : 'not-proved';
}

/** Files nobody asked for: they are listed, and prove nothing. */
export function otherFiles(
  rows: readonly TestRow[],
  asked: ReadonlySet<string>,
): OtherFile[] {
  const files = new Map<string, OtherFile>();
  for (const { file, outcome } of rows) {
    if (asked.has(file)) continue;
    const f = files.get(file) ?? { file, tests: 0, failed: 0 };
    f.tests += 1;
    if (outcome === 'fail') f.failed += 1;
    files.set(file, f);
  }
  return [...files.values()].sort((a, b) => (a.file < b.file ? -1 : 1));
}
