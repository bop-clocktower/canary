// Ingest reporter: the per-test entry shapes, in a leaf module.
//
// `redact.ts` needs these to type its inputs and `payload.ts` calls into
// `redact.ts`, so declaring them in `payload.ts` made a type-only import cycle
// that harness 13's arch gate counts (`circular-deps`). `payload.ts`
// re-exports both, so every existing importer is unchanged.

export interface ResultEntry {
  full_title: string;
  test_file: string;
  status: string;
  duration_ms?: number;
  error_message?: string;
  error_stack?: string;
  retries: number;
  tags: string[];
  area?: string;
  /** Dashboard feature slugs; absent = the suite said nothing (see `resolveFeatures`). */
  features?: string[];
  /**
   * Notes sent as TestTracker `annotations`: a `description` from Playwright
   * (#1151), or `counts` from a rolled-up JUnit testcase (#1864). Absent = none
   * sent.
   */
  annotations?: { type: string; description: string }[];
}

/** One test the run collected, whether or not it ran (the suite's denominator). */
export interface CollectedEntry {
  full_title: string;
  test_file: string;
  tags: string[];
  area?: string;
  features?: string[];
}
