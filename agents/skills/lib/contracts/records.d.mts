// Types of the canary QA data contracts: canary.run/1, canary.assessment/1 and
// canary.site/1. The *.v1.schema.json files are the contract; these say the
// same in types, so a wrong field name on a record fails the typecheck
// (#1593). contracts-record-types.test.ts holds the two equal.
//
// Only a VALIDATED document has these types. What a file or a fetch returns is
// `unknown` until validateDocument, or a producer that ran it, has vouched for
// it. Unknown fields are tolerated at run time (D3) and absent here on purpose.

export interface Scope {
  id: string;
  env: string;
}

export type TestStatus =
  'passed' | 'failed' | 'flaky' | 'skipped' | 'timed_out' | 'interrupted';

export type RunStatus = 'passed' | 'failed' | 'cancelled';

export interface TestRef {
  title: string;
  file: string;
}

export interface TestResult extends TestRef {
  status: TestStatus;
  duration_ms: number;
  retries: number;
  area: string | null;
  tags: string[];
  error: { message: string; stack: string | null } | null;
  /** Absent = the suite said nothing; [] = the test covers no feature. */
  features?: string[];
  description?: string | null;
  /** null = the label it was given was not valid. */
  ran_against?: string | null;
}

export type Totals = Record<TestStatus | 'total', number>;

/** What a run says about itself, beside its results. */
export interface RunInfo {
  id: string;
  suite: string;
  branch: string | null;
  commit_sha: string | null;
  started_at: string;
  finished_at: string;
  ci_url: string | null;
  status: RunStatus;
  shard: { index: number; total: number } | null;
  level?: string | null;
  ran_against?: string | null;
}

export interface RunRecord {
  contract: 'canary.run/1';
  scope: Scope;
  producer: { name: string; version: string; channel: string };
  run: RunInfo;
  totals: Totals;
  /** null = not carried in this record; [] = zero tests. */
  results: TestResult[] | null;
  /** null = not reported; [] = none collected. */
  collected: TestRef[] | null;
}

export interface Assessment {
  contract: 'canary.assessment/1';
  scope: Scope;
  source: string;
  metric: string;
  status: 'healthy' | 'degraded' | 'critical' | 'not-assessed' | 'observed';
  value: number | boolean | null;
  unit: string | null;
  reason: string | null;
  evidence: {
    tier: 'coverage-verified' | 'graph-verified' | 'heuristic' | null;
    denominator: number | null;
  };
  observed_at: string;
  sources: string[];
  verified_by: string | null;
  verified_at: string | null;
}

/** A suite the project says to expect. */
export interface DeclaredSuite {
  scope: Scope;
  suite: string;
  level?: string | null;
}

export interface Feature {
  slug: string;
  name: string;
}

export interface TagGroup {
  prefix: string;
  label: string;
}

/** One item of the reporting standard. */
export type StandardItem =
  | 'suites'
  | 'level'
  | 'features'
  | 'collected'
  | 'descriptions'
  | 'quarantine'
  | 'measures';

export interface NotApplicable {
  item: StandardItem;
  reason: string;
}

/** One distinct flaky test over the window. */
export interface FlakyTest extends TestRef {
  scope: Scope;
  suite: string;
  flaky_runs: number;
  window_runs: number;
}

/** One skipped or removed test. */
export interface RegisterEntry extends TestRef {
  scope: Scope;
  kind: string;
  reason: string;
  recorded_at: string;
  commit: string;
  cause: string | null;
  issue: string | null;
  expires_on?: string | null;
}

export interface SiteFeed {
  contract: 'canary.site/1';
  generated_at: string;
  scopes: Scope[];
  /** null = none declared, which is not the same as []. */
  suites: DeclaredSuite[] | null;
  runs: RunRecord[];
  flaky: FlakyTest[];
  assessments: Assessment[];
  register: RegisterEntry[];
  features?: Feature[] | null;
  tag_groups?: TagGroup[] | null;
  not_applicable?: NotApplicable[] | null;
  sample?: boolean;
}
