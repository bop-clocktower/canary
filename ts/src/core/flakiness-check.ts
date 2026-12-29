/**
 * ci-ready's flakiness check over a non-empty run history (#604, #1506).
 *
 * Split out of `ci-ready.ts` to keep that module under its file-length budget.
 * The window is per suite, newest first by timestamp (`suiteWindows`); one
 * suite renders exactly as the check always has, several name each suite's
 * denominator. The skip cases (no store, unreadable store, no runs) stay in
 * `ci-ready.ts`, which owns the store input. Pure: callers pass the runs in.
 *
 * Rows from deleted test files retire before scoring (#1500; the rule is on
 * `flake-retirement.ts`). The score's prose changes only when something retired:
 * the rest of what retirement has to say is on the report and in its notes, so a
 * reason consumers pin stays the reason they pin.
 */
import {
  flakeSignals,
  suiteWindows,
  type FlakeSignal,
  type SuiteWindow,
} from './flake-signals.js';
import {
  applyRetirement,
  type FlakinessRetirement,
} from './flake-retirement.js';
import type { InventoryInput } from './inventory-checks.js';
import type { WorkingTree } from './working-tree.js';
import {
  MIN_WINDOW_RUNS,
  NOT_MEASURABLE_NOTE,
  MEASURABILITY_UNKNOWN_NOTE,
  insufficientHistoryNote,
  measurabilityOf,
  type FlakyMeasurable,
} from '../util/flake-window.js';

/** The run fields the flakiness check reads. */
interface ScoredRun {
  suite?: string | null;
  timestamp?: string | null;
  reporter_format?: string | null;
  tests?: { test_name: string; status: string; test_file?: string | null }[];
}

interface FlakinessScore {
  check: CiCheck;
  retirement: FlakinessRetirement;
}

/**
 * The flakiness check. Structurally identical to `CiCheck` in `ci-ready.ts`,
 * and declared here rather than imported so the dependency runs one way only
 * (ci-ready -> flakiness-check), the same pattern as `inventory-checks.ts`.
 */
interface CiCheck {
  name: string;
  verdict: 'pass' | 'warn' | 'fail';
  reason: string;
  measure: CheckMeasure | null;
}

interface CheckMeasure {
  value: number;
  unit: 'ratio';
  denominator: number;
}

/** Matches `canary analyze flaky`'s defaults: a 30-run window, 10% flake rate. */
const FLAKY_WINDOW_RUNS = 30;
const FLAKY_FAIL_RATE = 0.1;
/** One event can be over the rate in a short history, so it only warns (#1523). */
const FLAKY_FAIL_EVENTS = 2;
const MAX_NOTE_FILES = 5;

/**
 * The measurability suffix for a clean window (#604 G3/SC4).
 *
 * A zero from a vitest-only window is STRUCTURAL: the vitest reader never
 * writes the `flaky` status, so no retry flake could have been observed
 * whatever the suite did. An unstamped legacy window cannot rule the status
 * out either way, so it says UNKNOWN rather than claiming a measured zero.
 */
function measurabilitySuffix(measurable: FlakyMeasurable): string {
  if (measurable === 'no') return `; ${NOT_MEASURABLE_NOTE}`;
  if (measurable === 'unknown') return `; ${MEASURABILITY_UNKNOWN_NOTE}`;
  return '';
}

/** A clean window's 0 is a measurement only when a flake was observable. */
function cleanMeasure(window: ScoredRun[]): CheckMeasure | null {
  if (measurabilityOf(window) !== 'yes') return null;
  return { value: 0, unit: 'ratio', denominator: window.length };
}

/**
 * A window with no findings (#604 G2/SC1).
 *
 * Below {@link MIN_WINDOW_RUNS} this is an ABSTENTION, not a pass: "0 flaky
 * across 2 run(s)" was the false green this check shipped for months. Warn
 * rather than skip (Decision D6), so the check stays visible in the report.
 */
function scoreCleanWindow(window: ScoredRun[]): CiCheck {
  const name = 'flakiness';
  const runsRead = window.length;
  const windowNote = `(window ${FLAKY_WINDOW_RUNS})`;
  if (runsRead < MIN_WINDOW_RUNS) {
    return {
      name,
      verdict: 'warn',
      reason: `${insufficientHistoryNote(runsRead)} ${windowNote} \u{2014} no flake verdict`,
      measure: null,
    };
  }
  return {
    name,
    verdict: 'pass',
    reason:
      `0 flaky or alternating tests across ${runsRead} run(s) ${windowNote}` +
      measurabilitySuffix(measurabilityOf(window)),
    measure: cleanMeasure(window),
  };
}

/** Names what left the denominator: a check must not go green by deletion. */
function retiredSuffix(retirement: FlakinessRetirement): string {
  const worst = retirement.retired[0];
  if (!worst) return '';
  const was =
    worst.axis === null
      ? ''
      : `, was ${Math.round(worst.rate * 100)}% on ${worst.axis}`;
  return (
    `; ${retirement.retired_count} retired test(s) excluded ` +
    `(${worst.file} \u{203A} ${worst.title}${was})`
  );
}

/** Score flakiness over a NON-EMPTY run history. */
export function scoreFlakyRuns(
  runs: ScoredRun[],
  inventory: InventoryInput,
  tree: WorkingTree | null,
): FlakinessScore {
  const { windows, retirement } = applyRetirement(
    suiteWindows(runs, FLAKY_WINDOW_RUNS),
    inventory,
    tree,
  );
  // One suite reads exactly as it always has; several name each denominator.
  const check =
    windows.length === 1 ? scoreWindow(windows[0]!.runs) : scoreSuites(windows);
  check.reason += retiredSuffix(retirement);
  return { check, retirement };
}

/** Up to {@link MAX_NOTE_FILES} items, then how many more there are. */
function capped(items: string[], sep: string): string {
  const more = items.length - MAX_NOTE_FILES;
  const named = items.slice(0, MAX_NOTE_FILES).join(sep);
  return more > 0 ? `${named}${sep}and ${more} more` : named;
}

/**
 * A rename retires the old file's rows while the title lives on (#1561 F2):
 * the retirement stands by decision, so the output has to say it happened.
 */
function titleMatchNote(r: FlakinessRetirement): string[] {
  if (r.title_matches.length === 0) return [];
  const named = capped(
    r.title_matches.map(
      (m) =>
        `retired ${m.file} \u{203A} ${m.title}, but the same title exists in ${m.live_files.join(', ')}`,
    ),
    '; ',
  );
  return [
    `Flakiness retirement warning: ${r.title_matches.length} retired test(s) share a title with a live file, so a rename may have taken live history with it (${named}).`,
  ];
}

/**
 * The renderers' lines for what stayed scored, could not be judged, or retired
 * under a title that lives on. A deleted test that keeps scoring is a false
 * fail, and it should be explainable from the output rather than from this
 * module's docs.
 */
export function retirementNotes(r: FlakinessRetirement | null): string[] {
  if (r === null) return [];
  if (!r.applied) {
    return [
      `Flakiness retirement not applied: ${r.reason}; tests from deleted files keep scoring until they age out.`,
    ];
  }
  const notes: string[] = [];
  if (r.unmatched_rows > 0) {
    notes.push(
      `Flakiness retirement: ${r.unmatched_rows} row(s) with no test_file stayed scored; they cannot be matched to a file.`,
    );
  }
  if (r.kept.length > 0) {
    // A scoped inventory can leave hundreds here on every run; --json has them all.
    const named = capped(
      r.kept.map((k) => `${k.file}: ${k.why}`),
      ', ',
    );
    notes.push(
      `Flakiness retirement: ${r.kept.length} file(s) missing from the inventory stayed scored (${named}).`,
    );
  }
  return [...notes, ...titleMatchNote(r)];
}

/** The worst of a set of signals; a tie keeps the first seen. */
function worstOf(signals: [string, FlakeSignal][]): [string, FlakeSignal] {
  return signals.reduce((a, b) => (b[1].rate > a[1].rate ? b : a));
}

/**
 * Fails only on a test that meets BOTH conditions itself (#1523), and names
 * that test even when a single-event one has a higher rate.
 */
function flakyCheck(found: [string, FlakeSignal][], across: string): CiCheck {
  const failing = found.filter(
    ([, s]) => s.rate >= FLAKY_FAIL_RATE && s.events >= FLAKY_FAIL_EVENTS,
  );
  const fails = failing.length > 0;
  const [name, worst] = worstOf(fails ? failing : found);
  const limit = FLAKY_FAIL_RATE * 100;
  const rounded = Math.round(worst.rate * 100);
  // 9.6% must not read as "10%" beside a rule that fails at 10%.
  const pct =
    worst.rate < FLAKY_FAIL_RATE ? Math.min(rounded, limit - 1) : rounded;
  const rule =
    `; fails only when one test has ${limit}% or more ` +
    `and ${FLAKY_FAIL_EVENTS} or more events`;
  return {
    name: 'flakiness',
    verdict: fails ? 'fail' : 'warn',
    reason:
      `${found.length} flaky or alternating test(s) across ${across}; ` +
      `${fails ? 'failing on' : 'worst is'} ${name} at ` +
      `${pct}% on ${worst.axis}, ` +
      `${worst.events} separate event${worst.events === 1 ? '' : 's'}` +
      (fails ? '' : rule),
    measure: {
      value: worst.rate,
      unit: 'ratio',
      denominator: worst.denominator,
    },
  };
}

/** A single suite's window, named without its suite. */
function scoreWindow(window: ScoredRun[]): CiCheck {
  const signals = flakeSignals(window);
  if (signals.size === 0) return scoreCleanWindow(window);
  const across = `${window.length} run(s) (window ${FLAKY_WINDOW_RUNS})`;
  return flakyCheck([...signals], across);
}

/**
 * Several suites (#1506): each test is scored over its own suite's window, and
 * the reason names every suite's denominator, so "across 30 run(s)" can no
 * longer pass for 30 runs of each test. A clean result passes only when EVERY
 * suite clears the sample floor -- one thin suite's zero is an abstention.
 */
function scoreSuites(windows: SuiteWindow<ScoredRun>[]): CiCheck {
  const across =
    windows.map((w) => `${w.suite}: ${w.runs.length} run(s)`).join(', ') +
    ` (window ${FLAKY_WINDOW_RUNS} per suite)`;
  const found: [string, FlakeSignal][] = [];
  for (const w of windows) {
    for (const [nm, sig] of flakeSignals(w.runs)) {
      found.push([`${nm} in ${w.suite}`, sig]);
    }
  }
  if (found.length > 0) return flakyCheck(found, across);
  const thin = windows.filter((w) => w.runs.length < MIN_WINDOW_RUNS);
  if (thin.length > 0) {
    const notes = thin.map(
      (w) => `${w.suite}: ${insufficientHistoryNote(w.runs.length)}`,
    );
    return {
      name: 'flakiness',
      verdict: 'warn',
      reason: `${notes.join(', ')}; across ${across} \u{2014} no flake verdict`,
      measure: null,
    };
  }
  const all = windows.flatMap((w) => w.runs);
  return {
    name: 'flakiness',
    verdict: 'pass',
    reason:
      `0 flaky or alternating tests across ${across}` +
      measurabilitySuffix(measurabilityOf(all)),
    measure: cleanMeasure(all),
  };
}
