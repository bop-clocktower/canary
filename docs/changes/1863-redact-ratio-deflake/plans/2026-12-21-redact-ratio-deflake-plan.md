# Plan: deflake the planted-quadratic scaling ratio (#1863)

**Issue:** #1863 · **Branch:** `fix/1863-redact-ratio-deflake` · **Fleet:**
cicd-fleet, run fc1221 · **Method:** harness-debugging (4 phases)

## Symptom

`ts/test/redact-parity.test.ts` › `confirmedScalingRatio (#1813)` › "reads a
quadratic backtracking regex above the bound" failed once on main with
`expected 7.884231777440032 to be greater than 8`. That was run 47996146455, job
"TS engine (pilot)", SHA `0367ad3d`, 2026-12-08, under `vitest run --coverage`.
The test code did not change before or after the failure, and later main runs
were green.

## Root cause

`scalingRatio` divides the fastest per-call time at 4n by the fastest at n.
Preemption only adds time, so if all 7 n-samples are slowed, the denominator
grows and the ratio drops. A real quadratic can then read under 8.
`confirmedScalingRatio` only took a second reading when the first was at or over
the bound, and then kept the lower of the two. That protects the expected-below
case (real redactors) from a high reading caused by noise. The expected-above
case (the planted `/a*b/` quadratic) had no protection from a low reading caused
by noise. Its first reading went straight to the assertion.

The issue predates this change: the doc comment already recorded planted
readings as low as 9.59 under 10 busy loops. On a slower runner with coverage,
the same noise reached 7.88.

## Fix (option (a), chosen by a human)

- Extract a pure `confirmReading(measure, expected)` that takes an
  `ExpectedSide` (`'below' | 'above'`). `confirmedScalingRatio` now requires
  callers to say which side of the bound they expect.
- `'below'` behaves exactly as before: a second reading only when the first is
  `>= 8`, keeping the lower. This side is used by the linear-scan control and
  all 24 real-redactor cases.
- `'above'` is the mirror image: a second reading only when the first is `<= 8`,
  keeping the higher. Only the planted quadratic uses it.
- The doc comment explains both sides and references #1827 and #1863.

### Constraints kept

`MAX_SCALING_RATIO` is still 8. There is no vitest `retry`, no skip, and no
weakened assertion. At most one extra reading is taken, and only in the
direction noise pushes. A non-backtracking regex engine still fails the planted
case loudly, because it reads about 4 on both tries.

## Assumptions and defaults

- Readings exactly at 8 get a second look on the `'above'` side, because the
  assertion is a strict `> 8`. The `'below'` side already re-measures at `>= 8`.
- `expected` is required, with no default. A new caller has to decide which side
  it expects, so the planted-only mode cannot leak onto a real redactor.
- The fake-measurement unit tests stand in for a timing reproduction. This Mac
  never pushed the planted case under 8: its lowest first reading was 15.6, even
  with coverage on and 20 CPU hogs. A timing reproduction is not available
  locally.

## Verification plan

1. Regression tests (TDD): six `confirmReading (#1863)` cases with a fake
   sequence of readings. They are run against the extracted helper with the old
   semantics, which must go red, and then against the fix, which must go green.
2. Run the file 20 times under load (10 `yes` hogs, 2 vitest processes in
   parallel, 10-core Mac), logging the ratios temporarily. The logging is not
   committed.
3. Run the four gates from `ts/`: build, typecheck, format:check, test.

## Results

1. Old semantics: 3 of the 6 new cases were red, including
   `expected 7.884231777440032 to be 14`, which is the exact #1863 reading
   returned unchecked. With the fix, 89/89 tests in the file pass.
2. Under load, 20 times:
   - The planted quadratic passed in **20 of 20** runs. All 20 readings were
     above the bound (12.64 to 17.21), with 0 at or under 8.
   - The linear control read 3.93 to 4.00.
   - The file passed in **19 of 20** runs. The one failure was a different,
     linear-side case: `npm redactor stays linear on a long a:// run` read 9.18.
     The baseline before the change, run under coverage with 20 hogs, showed the
     same failure (`history … a://`, 8.28). Without load, `a://` reads 3.98 to
     4.14, so it is linear, and the high readings are noise that gets past the
     min-of-two check. This is filed as #1904 and is outside this change, which
     keeps the linear side unchanged.
3. Gates, all run from `ts/`: build passed, typecheck passed, format:check
   passed, and `npm test` (with coverage) passed 413/413 files and 8690 tests,
   with 3 skipped.
