// Types the site kit's modules share: what model.js and suites.js make of a
// feed, and what a panel gives back. The feed's own records are the contract's,
// in contracts/records.d.mts. Beside the kit, not in it: canary-barda copies the
// whole kit directory into every site it builds.

import type {
  DeclaredSuite,
  RunRecord,
  RunStatus,
  Scope,
  SiteFeed,
  StandardItem,
  TestResult,
  Totals,
} from './contracts/records.d.mts';

/** How many of a run's shards reported; only an incomplete run must have any. */
type Shards = { reported: number; total: number };
type Completeness =
  | { incomplete: true; shards: Shards }
  | { incomplete: false; shards: Shards | null };

/** One run whatever its shards, as model.js merges them. */
export type LogicalRun = RunFacts & Completeness;

interface RunFacts {
  /** The feed's own run records this logical run was merged from. */
  records: RunRecord[];
  scope: Scope;
  suite: string;
  id: string;
  /** Milliseconds, or NaN when a shard's finish is not a real date. */
  finished: number;
  status: RunStatus;

  totals: Totals;
  /** null when any shard came without results. */
  results: TestResult[] | null;
  carried: TestResult[];
  ciUrl: string | null;
  level: string | null;
  // canary:allow-untested a type only, checked by typecheck; model.js sets it
  /** What its tests ran against, strongest first; `unknown` when unsaid. */
  ranAgainst: string[];
  collected: boolean;
}

/** One suite: its latest run, if it has reported, and all of them. */
export interface SuiteRow extends DeclaredSuite {
  level: string | null;
  runs: LogicalRun[];
  latest: LogicalRun | undefined;
}

/** A suite that has reported. */
export type ReportedSuite = SuiteRow & { latest: LogicalRun };

/** A suite whose latest run can be counted test by test. */
export type CountableSuite = SuiteRow & {
  latest: LogicalRun & { results: TestResult[] };
};

export type TimeProblem = 'undated' | 'future';

export type SuiteState =
  | 'never-reported'
  | TimeProblem
  | 'dark'
  | 'incomplete'
  | 'passing'
  | 'failing'
  | 'cancelled';

export interface StateText {
  state: SuiteState;
  text: string;
}

/** Tests counted into one table cell. */
export interface Cell {
  passed: number;
  ran: number;
}

/** A suite with its state in words, as verdict.js judges it. */
export type JudgedSuite = SuiteRow & StateSaid;
interface StateSaid {
  state: SuiteState;
  said: string;
}

/** The answer a page leads with, and every suite it cannot speak for. */
export interface Verdict {
  tone: 'pass' | 'fail' | 'unproven';
  title: string;
  lines: string[];
  unproven: string[];
}

export type ItemState =
  'reported' | 'partly-reported' | 'not-reported' | 'not-applicable';

/** What standard.js finds out about one item of the reporting standard. */
export interface Finding {
  state: ItemState;
  detail: string | null;
  why: string | null;
}

export interface StandardRow extends Finding {
  item: StandardItem;
  label: string;
}

/** One thing that needs a person, as its rule found it. */
export interface Found {
  text: string;
  panel: string;
  url?: string | null;
}

export interface AttentionItem extends Found {
  kind: string;
  state: string;
  url: string | null;
}

/** One entry of canary.sites/1, which canary-barda writes for the picker. */
export interface SiteEntry {
  slug: string;
  title: string;
  sample: boolean;
  /** Trimmed: each suite's latest run, with only the tests its verdict reads. */
  latest: SiteFeed;
  has_results: boolean;
  standard: StandardRow[];
}

export interface SitesIndex {
  contract: 'canary.sites/1';
  sites: SiteEntry[];
}

/** What a panel shows, and every reason it could not show something. */
export interface Built {
  nodes: Node[];
  abstentions: string[];
}

/** The part of `fetch` the kit uses; the body is not vouched for. */
export type FetchJson = (
  url: string,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
