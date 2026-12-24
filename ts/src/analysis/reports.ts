/**
 * Markdown report builders for cross-suite analysis.
 *
 * Pure functions: pre-fetched query rows in, Markdown out. No I/O. Every
 * repository-derived cell goes through `md` or `mdCode` (#2000).
 *
 * Number formatting:
 * - `round1` reproduces Python's round-half-to-even so `round(x, 1)` matches.
 * - `num1` keeps one decimal ("50.0", "33.3"), matching Python `str(float)`.
 */

import type {
  AreaHealthRow,
  CommonFailureRow,
  FlakyRow,
  RegressionRow,
  SpikeRow,
} from './rows.js';
import { num1, formatWithDecimalPoint, round1 } from '../util/round.js';
import {
  buildFlakyTestsReport,
  md,
  mdCode,
  type FlakyWindow,
} from './flake/report.js';
import { def } from '../util/coalesce.js';
import { compareText, sortedByTime } from '../util/order.js';

// Re-exported for the many existing `reports.js` importers and tests.
export { buildFlakyTestsReport, round1 };

// ---------------------------------------------------------------------------
// Spikes report
// ---------------------------------------------------------------------------

interface Spike {
  suite: string;
  earlyFailRate: number;
  recentFailRate: number;
  increasePct: number;
  since: string;
}

function groupBySuite(rows: SpikeRow[]): Map<string, SpikeRow[]> {
  const bySuite = new Map<string, SpikeRow[]>();
  for (const r of rows) {
    const bucket = bySuite.get(r.suite);
    if (bucket) bucket.push(r);
    else bySuite.set(r.suite, [r]);
  }
  return bySuite;
}

function suiteFailRate(rr: SpikeRow[]): number {
  // Matches Python: `total` sums only rows with total > 0, but `failed` sums
  // every row (including total === 0 rows).
  const total = rr.reduce((acc, r) => acc + (r.total > 0 ? r.total : 0), 0);
  const failed = rr.reduce((acc, r) => acc + r.failed + def(r.flaky, 0), 0);
  return total > 0 ? (failed / total) * 100 : 0.0;
}

function detectSpikes(rows: SpikeRow[], deltaPp: number): Spike[] {
  const spikes: Spike[] = [];
  for (const [suite, suiteRows] of groupBySuite(rows)) {
    const s = sortedByTime(suiteRows);
    if (s.length < 4) continue;
    const mid = Math.floor(s.length / 2);
    const early = suiteFailRate(s.slice(0, mid));
    const recent = s.slice(mid);
    const recentRate = suiteFailRate(recent);
    const increase = recentRate - early;
    if (increase < deltaPp) continue;
    spikes.push({
      suite,
      earlyFailRate: round1(early),
      recentFailRate: round1(recentRate),
      increasePct: round1(increase),
      since: recent[0]!.timestamp.slice(0, 10),
    });
  }
  return spikes;
}

export function buildFailureSpikesReport(
  rows: SpikeRow[],
  deltaPp: number,
): string {
  if (rows.length === 0) {
    return 'No run data available for spike detection.\n';
  }
  const spikes = detectSpikes(rows, deltaPp);
  if (spikes.length === 0) {
    return `No spikes detected (threshold: ${formatWithDecimalPoint(deltaPp)}pp increase in failure rate).\n`;
  }

  const lines = [
    `## Failure Spikes (threshold: ≥ ${formatWithDecimalPoint(deltaPp)}pp increase)\n`,
    '| Suite | Early Fail % | Recent Fail % | Increase | Since |',
    '|-------|-------------|--------------|----------|-------|',
  ];
  for (const s of spikes.sort((a, b) => b.increasePct - a.increasePct)) {
    lines.push(
      `| ${md(s.suite)} | ${num1(s.earlyFailRate)}% | ${num1(s.recentFailRate)}% ` +
        `| +${num1(s.increasePct)}pp | ${md(s.since)} |`,
    );
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Area health report
// ---------------------------------------------------------------------------

export function buildAreaHealthReport(
  rows: AreaHealthRow[],
  weeks: number,
): string {
  if (rows.length === 0) return 'No area health data available.\n';

  const byArea = new Map<string, AreaHealthRow[]>();
  for (const r of rows) {
    const key = `${r.area}\0${r.suite ?? ''}`;
    const bucket = byArea.get(key);
    if (bucket) bucket.push(r);
    else byArea.set(key, [r]);
  }

  // A week label ("2026-W09") is not a time, so a group with one sorts as text.
  const sortKey = (r: AreaHealthRow): string => r.week ?? r.timestamp ?? '';

  interface AreaEntry {
    area: string;
    suite: string;
    startRate: number;
    endRate: number;
    dropPp: number;
    degrading: boolean;
  }
  const allAreas: AreaEntry[] = [];
  for (const [key, areaRows] of byArea) {
    const [area, suite] = key.split('\0') as [string, string];
    const sorted = areaRows.some((r) => r.week != null)
      ? [...areaRows].sort((a, b) => compareText(sortKey(a), sortKey(b)))
      : sortedByTime(areaRows);
    const rates = sorted
      .map((r) => r.pass_rate)
      .filter((v): v is number => v !== null && v !== undefined);
    if (rates.length === 0) continue;
    const drop = (rates[0]! - rates[rates.length - 1]!) * 100;
    allAreas.push({
      area,
      suite,
      startRate: round1(rates[0]! * 100),
      endRate: round1(rates[rates.length - 1]! * 100),
      dropPp: round1(drop),
      degrading: drop >= 5,
    });
  }

  if (allAreas.length === 0) return 'No area health data available.\n';

  const lines = [
    `## Area Health (last ${weeks} weeks)\n`,
    '| Area | Suite | Start % | Now % | Trend |',
    '|------|-------|---------|-------|-------|',
  ];
  for (const d of allAreas.sort((a, b) => b.dropPp - a.dropPp)) {
    const trend = d.degrading ? `↓ ${num1(d.dropPp)}pp` : '→ stable';
    lines.push(
      `| ${md(d.area)} | ${md(d.suite)} | ${num1(d.startRate)}% | ${num1(d.endRate)}% | ${trend} |`,
    );
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Common failures report
// ---------------------------------------------------------------------------

interface FailureEntry {
  errorPrefix: string;
  suites: Set<string>;
  tests: string[];
  category: string;
}

function groupFailuresByPrefix(
  rows: CommonFailureRow[],
): Map<string, FailureEntry> {
  const byPrefix = new Map<string, FailureEntry>();
  for (const r of rows) {
    const err = (r.error_text || '').slice(0, 200);
    if (!err) continue;
    let entry = byPrefix.get(err);
    if (!entry) {
      entry = {
        errorPrefix: err,
        suites: new Set(),
        tests: [],
        category: def(r.failure_category, 'other'),
      };
      byPrefix.set(err, entry);
    }
    entry.suites.add(r.suite);
    entry.tests.push(r.test_name);
  }
  return byPrefix;
}

export function buildCommonFailuresReport(
  rows: CommonFailureRow[],
  minSuites: number,
): string {
  if (rows.length === 0) return 'No failure data available.\n';

  const crossSuite = [...groupFailuresByPrefix(rows).values()].filter(
    (v) => v.suites.size >= minSuites,
  );
  if (crossSuite.length === 0) {
    return `No common failures appearing in ≥ ${minSuites} suites.\n`;
  }

  const lines = [`## Common Failures (appearing in ≥ ${minSuites} suites)\n`];
  for (const entry of crossSuite.sort(
    (a, b) => b.suites.size - a.suites.size,
  )) {
    const suitesStr = md([...entry.suites].sort(compareText).join(', '));
    const testCount = new Set(entry.tests).size;
    lines.push(`### ${mdCode(`${entry.errorPrefix.slice(0, 80)}…`)}\n`);
    lines.push(`- **Suites:** ${suitesStr}`);
    lines.push(`- **Category:** ${md(entry.category)}`);
    lines.push(`- **Affected tests:** ${testCount}`);
    lines.push('');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Regression candidates report
// ---------------------------------------------------------------------------

export function buildRegressionCandidatesReport(rows: RegressionRow[]): string {
  if (rows.length === 0) return 'No regression candidates detected.\n';

  const lines = [
    '## Regression Candidates\n',
    '| Test | Suite | Area | Green Streak | First Failure |',
    '|------|-------|------|-------------|---------------|',
  ];
  for (const r of rows) lines.push(regressionRow(r));
  return lines.join('\n') + '\n';
}

function regressionRow(r: RegressionRow): string {
  const streak = def(r.green_streak, '?');
  const commit = String(def(r.first_failure_commit, '?')).slice(0, 8);
  // `|| '—'` (not def) mirrors Python `r.get('area') or '—'`: empty string → —.
  return (
    `| ${md(r.test_name)} | ${md(def(r.suite, ''))} | ${r.area ? md(r.area) : '—'} ` +
    `| ${md(streak)} runs | ${md(commit)} |`
  );
}

// ---------------------------------------------------------------------------
// Digest
// ---------------------------------------------------------------------------

export function buildDigest(args: {
  flaky: FlakyRow[];
  spikes: SpikeRow[];
  areaHealth: AreaHealthRow[];
  commonFailures: CommonFailureRow[];
  regressionCandidates: RegressionRow[];
  windowRuns: number;
  deltaPp: number;
  weeks: number;
  minSuites: number;
  /** The window the flaky rows were read over (#604); absent means UNKNOWN. */
  flakeWindow?: FlakyWindow | null;
}): string {
  const sections = [
    '# Fleet Health Digest\n',
    '## Flaky Tests\n\n' +
      buildFlakyTestsReport(
        args.flaky,
        args.windowRuns,
        10.0,
        def(args.flakeWindow, null),
      ),
    '## Spikes\n\n' + buildFailureSpikesReport(args.spikes, args.deltaPp),
    '## Area Health\n\n' + buildAreaHealthReport(args.areaHealth, args.weeks),
    '## Common Failures\n\n' +
      buildCommonFailuresReport(args.commonFailures, args.minSuites),
    '## Regression Candidates\n\n' +
      buildRegressionCandidatesReport(args.regressionCandidates),
  ];
  return sections.join('\n---\n');
}
