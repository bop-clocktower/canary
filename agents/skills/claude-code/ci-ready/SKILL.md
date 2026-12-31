---
name: canary-ci-ready
description: >
  Analyses a test suite for CI readiness: coverage depth, flakiness, assertion
  quality, critical path coverage, and suite runtime. Accepts documented
  failures (quarantined tests with linked open issues count as verified).
  Investigates config/auth failures using the consuming repo's declared
  user_catalog_skill.
---

# Canary: CI Ready

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

Analyses a test suite across five dimensions and produces a readiness score. Use
this before promoting a suite to CI, or as the convergence gate in
`/canary-test-pipeline`.

**Deterministic scorer:** run `canary ci-ready [--root <dir>] [--json]` first.
It scores every check that has a real input and reports `skip`, naming the
missing input, for every check that does not. An input that exists but cannot be
read (a directory at the path, a 0-perm file) is a `skip` naming the path and
errno code, such as
`test-results/reports/history-v2.jsonl could not be read (EISDIR)`; it is never
read as absent. A run-history store whose content is unusable is the same kind
of `skip` on flakiness and suite runtime, naming the line:
`<path> could not be parsed (line 4: invalid JSON)` (or `not a JSON object`), or
`<path> has unsupported schema 9 (line 4; supported: 2, 3)`. One bad line skips
the whole store; the readable lines are never scored without it. A skip is never
a pass. Run `canary inventory` first so coverage depth, assertion quality and
critical paths have their input; flakiness and suite runtime read the
run-history store that `canary history record` writes. The verdict is `ready`
(all five passed), `incomplete` (nothing failed, something skipped or warned),
`not-ready` (exit 1) or `abstained` (nothing scored, exit 3).

## When to Use

- Before wiring a new test suite into CI for the first time

- When a CI run is failing and you need to understand why

- As part of `/canary-test-pipeline` (Phase 0 and convergence gate)

- When asked "is this suite ready for CI?"

- To see which test files a CI job actually runs, per journey and depth: the
  `wired` level of `canary coverage-map report` (`docs/guides/coverage-map.md`).

## The Five Checks

Run all five checks and score each pass / warn / fail.

### 1. Coverage depth

Read `.canary/test-inventory.json`, which `canary inventory` writes. Its
documented schema is in `docs/guides/test-inventory.md`, and depth there is a
static assertion tier (0/1/2). When the file is absent, lists zero tests, or has
an unknown `schema_version`, this check is a `skip`, not a pass or a fail. Run
`canary inventory` first, and `canary ci-ready` scores this check
deterministically.

Default threshold: depth ≥ 2 for all endpoints in critical areas. Override with
`--threshold <n>`.

- **pass** — all critical-area endpoints at depth ≥ threshold

- **warn** — some endpoints at depth 1 (hit but unasserted)

- **fail** — any critical-area endpoint at depth 0

### 2. Flakiness

The quarantine ledger is canary-katana's `.canary/quarantine.json`, which katana
and `canary-unquarantine quarantine` write. It decides which quarantines are
acceptable (classified with `canary-unquarantine`, below), not the flake score.
`canary ci-ready` scores flakiness from the run-history store: the last 30 runs
in `test-results/reports/history-v2.jsonl`. The check fails when one test is at
or over a 10% rate **and** has at least two separate events in the window
(#1523). Any other flaky test only warns, so one bad run cannot turn the check
red. An event is one run that passed on a retry, or one failure episode:
failures with no pass between them are a single episode, and a retry and a
separate failure add up to two. The reason line names the failing test and its
event count.

Since #604 Phase 2 the threshold is applied to **`max(flake_rate, flip_rate)`**,
not the flake rate alone. The flip rate is cross-run pass/fail alternation — the
axis the flake rate is structurally blind to, because `flaky` is a within-run
retry the vitest reader never writes. A test that goes passed, failed, passed,
failed across runs has a flake rate of 0, a flip rate of 100% and two events, so
it fails the check. The reason line names which axis produced the worst score. A
single step change (one flip) is not alternation; that is
`canary analyze regression-candidates`' subject.

A clean result is only a `pass` when the window is big enough to mean something
(#604). Below **10 runs** the check `warn`s with
`insufficient history: N of 10 runs` — zero findings out of two runs is an
abstention, not a clean suite. Zero runs still `skip`s. The reason line always
states the window, and when every run in it came from the vitest reader (which
has no `flaky` status) it adds `retry flakes not measurable` so a structural
zero is never read as a measured one.

Since #1500 rows from a deleted test file **retire**. A file retires only when
all six guards hold: it is not in the inventory (a `skipped` entry counts as
present); its name is one the inventory collects; another file in the same
directory and suite window is listed; live files in that directory at least
match the missing ones; it did not run after the inventory's `generated` time;
and (#1561) it is also absent from the working tree, so a stale inventory,
another package's same-named file, a bare stored name or a symlinked test cannot
retire a test that is on disk. The reason line names what retired, the output
warns when a retired title still lives in another file (a rename, which does
take that file's old history with it), and `--json` carries `retirement` with
`retired`, `kept`, `title_matches` and `unmatched_rows`. Retirement is
file-level, so a test deleted from a surviving file, rows with no `test_file`,
and the last file in a directory keep scoring until they age out (a false fail).
With no usable inventory every row scores as before and the output says
retirement was not applied. Rules: `docs/guides/test-inventory.md`.

A quarantined test is acceptable only when it has a linked open issue (Jira or
GitHub). Classify the katana ledger (`.canary/quarantine.json`) with
`canary skills run canary-unquarantine -- --json` rather than reading issue
state by hand. It follows hand-offs, so an issue closed because the finding was
filed upstream is judged on the upstream ticket. It also finds the markers the
ledger misses. Count each class:

- **blocked** (linked issue open) → counts as verified (documented, tracked)

- **candidate** (blocker resolved) → flag: the quarantine should be trialled
  with `canary-unquarantine trial`, never released on the ticket alone

- **unlinked** (no ticket named anywhere) → fail: unlinked quarantine blocks
  CI-ready

- **stale** (ledger row, no marker in code) → flag: the ledger claims a
  quarantine the code no longer has

- **unledgered** (marker in code, no row) → flag: run
  `canary-unquarantine migrate`

- **unit** (a parked Postman collection or Maestro flow with an `issue`, #1323)
  → counts as documented while its `expiry` is ahead or unset; flag it once
  expired. A trial cannot lift it: it runs again when moved out of its
  quarantine folder. A parked unit's row with no `issue` is **unlinked**, and
  one whose file is gone is **stale**, the same as any other row

- **abstained** (tracker unreadable) → not verified. Report it as unknown, never
  as clean. Zero ledger rows read is the same abstention.

### 3. Assertion quality

Read depth scores from the inventory. In critical-area endpoints:

- **pass** — all tests at depth ≥ 2 (shaped assertions: result.ok or equivalent)

- **warn** — some tests at depth 1 (status-only assertions)

- **fail** — majority of critical-path tests at depth 1

### 4. Critical path coverage

Only run this check if `.canary/critical-areas.json` is present.

Cross-reference the top 5 risk-scored areas from `critical-areas.json` against
`test-inventory.json`:

- **pass** — all top-5 areas have at least one test at depth ≥ 1, and the list
  is at most 30 days old

- **warn** — one area uncovered, or the list is older than 30 days or has no
  readable `generated` date (re-run `canary critical-areas`)

- **fail** — two or more top areas uncovered

- **skip** — `critical-areas.json` absent (note this in output, not a failure)

### 5. Suite runtime

Run history lives in `test-results/reports/history-v2.jsonl`.
`canary history record` writes run and test `duration_ms` for vitest JSON,
Playwright JSON and JUnit XML reports (pytest, jest-junit, surefire, Gradle).
The deterministic `canary ci-ready` CLI scores the p95 of run durations over the
last 30 runs that carry one, using the absolute thresholds in the fallback below
("vs. absolute threshold"). It reports `skip` when no stored run carries a
duration, such as a store of legacy records.

**With harness MCP available:** score the p95 against trend history rather than
an absolute clock. Call `get_perf_baselines` and compare this run's p95 to the
recorded baseline for the suite:

- **pass** — p95 within the baseline's tolerance, or an improvement
- **warn** — p95 regressed past tolerance but under 2× the baseline
- **fail** — p95 at or over 2× the baseline
- **skip** — no baseline recorded yet (this is a baseline-capture run, not a
  failure — say so in the output)

After scoring, record the run back into the baseline with
`update_perf_baselines` so the trend keeps moving. Do **not** record a run that
failed for unrelated reasons — a broken run's runtime is not a data point.

Regression beats absolute here. A suite that has always taken 11 minutes is a
fact of life; a suite that went from 3 minutes to 11 this week is the actual
signal, and an absolute threshold cannot tell those apart — it fails the first
forever and stays silent on the second until it crosses the line.

**Fallback (no MCP):** judge against absolute thresholds.

- **pass** — p95 under the configured timeout (default: 5 minutes)
- **warn** — p95 between 5–10 minutes
- **fail** — p95 over 10 minutes, or no run history (cannot assess)

State which mode was used in the output — "runtime vs. baseline" or "runtime vs.
absolute threshold" — so a reader knows whether a pass means "no regression" or
merely "under the clock".

## User Catalog Investigation

When a test fails with an auth, permission, or configuration error, ask the
**existence** question before the substitution question. "Do the accounts this
repo is configured with still exist?" is what actually resolves this failure
mode; "which user could I try instead?" quietly implies the configured ones are
fine, which is the opposite of what is true when accounts have been
decommissioned upstream.

### Step A — verify the configured accounts still exist

1. Read `user_catalog_skill` from `.canary/company.json` (a first-class field of
   `CompanyKnowledge`, so `canary company-knowledge show` reports it and the
   `.canary/company.<env>.json` cascade applies).
2. Resolve the accounts the repo is already configured with from the failure
   context and the suite's fixtures or environment.
3. If a catalog skill is declared, invoke
   `canary skills run <user_catalog_skill>` to list the accounts the catalog
   knows.
4. Pass both lists plus the declared slug to `verifyConfiguredAccounts` from
   `ts/src/core/company-knowledge.ts`, and report its `headline`:

   | Status          | How to report it                                                                                                                                 |
   | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
   | `all-missing`   | A near-certain diagnosis. State it as an account provisioning problem, not a test defect, and stop investigating the suite until it is resolved. |
   | `some-missing`  | Name each missing account; tests depending on them fail for an account reason.                                                                   |
   | `all-present`   | Accounts are not the cause. Continue to step B.                                                                                                  |
   | `cannot-verify` | An abstention, never a pass. Report the verdict's `reason` verbatim.                                                                             |

**Never report "accounts fine" from a check that did not run.** A
`cannot-verify` verdict means zero accounts were compared, and zero checked is
not a clean result.

### Step B — suggest an alternative user

Only once step A returned `all-present` or `cannot-verify`:

1. If a catalog skill is declared: invoke it with the required attributes from
   the error context; surface any matching user as a suggestion.
2. If absent, or no matching user found: present constructively —

   > "This failure may be a test user or test data configuration issue. Check
   > your user catalog if you have one, or set up the required test data before
   > re-running."

Never reference a specific catalog skill by name in output.

## Output Format

```text
CI Readiness — <repo-name>

  ✓ / ⚠ / ✗   <check name>   <brief finding>
  ...

  Score: N/5 — CI-READY  or  NOT CI-READY

  Runtime scored vs. baseline  |  vs. absolute threshold

  <gap list with suggested next actions>
```

Score of 5/5 = CI-READY. Any fail = NOT CI-READY. Warns do not block.

## Flags

- `--threshold <n>` — minimum depth for coverage check (default: 2)

## Related skills

- `/canary-test-pipeline` — orchestrates this skill as Phase 0 and convergence
  gate

- `/canary-critical-areas` — produces `critical-areas.json` used by check 4

- `canary-unquarantine` — audits quarantined tests against their tickets and
  releases them through a trial run of CI
