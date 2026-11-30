# Plan: deflake `canary-unquarantine-trial` (#1772)

**Date:** 2026-11-30 | **Issue:** #1772 | **Fleet:** cicd-fleet, run fc1130 |
**Scope:** test-only, `agents/skills/test/canary-unquarantine-trial.test.ts`

## Symptom

Under the full skills suite on a loaded machine, the teardown of one test fails:

```text
FAIL test/canary-unquarantine-trial.test.ts > verdict --apply refuses a manifest
that reaches outside the worktree > a manifest path that is, or passes through,
a symlink (#1562) > plain paths still settle
Error: ENOTEMPTY: directory not empty, rmdir '<tmp>/unq-trial-XXXX/origin.git/objects'
```

The issue comment also reports `Test timed out in 30000ms` in git-heavy cases
under load average 8 to 12.

## Investigation (harness-debugging, phase 1 to 3)

1. **Every git spawn in the file is synchronous.** The test's `git()` helper and
   the skill's `spawnRunner` both use `spawnSync`, and no test body is async. So
   no _direct_ child process can outlive a test. The human's "await the
   subprocesses before teardown" instruction is already met for direct children,
   and nothing needed changing there.
2. **Detached grandchildren do outlive the test.** A `GIT_TRACE2_EVENT` run of
   the file recorded 5,735 git process starts, and 571 of them were
   `git maintenance run --auto --detach`:
   - 295 as `push/receive-pack/maintenance`: every push to the bare `origin.git`
     runs auto maintenance on origin, from receive-pack;
   - 256 as `commit/maintenance`, 20 as `fetch/maintenance` in the working repo.

   The trace of one shows the parent exiting at the `detach` region while the
   daemon carries on and exits later, so it is still alive after the `git push`
   that started it has returned. Its lock is `objects/maintenance.lock` (a
   pre-created lock makes `maintenance run --auto` skip), and a forced
   `maintenance run --detach --task=gc` was seen rewriting `objects/` after the
   command had returned. That is the directory named in the ENOTEMPTY.

3. **The failing test fits the mechanism.** Both occurrences, the issue's and
   this lane's reproduction, are the same test, `plain paths still settle`. It
   is the one case in its group that settles: its last write to origin is the
   skill's own push, followed only by a read-only `rev-parse` before `afterEach`
   deletes the tree. So the maintenance daemon from that push has the least time
   to finish before the teardown.
4. **Why `-c` does not help.** The skill already passes
   `-c gc.auto=0 -c maintenance.auto=false` on its own git calls, and
   receive-pack still ran maintenance on origin 295 times. Git clears
   `GIT_CONFIG_PARAMETERS` and `GIT_CONFIG_COUNT` for a local origin's
   receive-pack. The file's own comment on the global-hook test records the same
   thing ("A local origin's receive-pack gets a clean config environment").
   `GIT_CONFIG_GLOBAL` is not cleared, so the setting has to live in the global
   config file.

### Root cause

The fixture repositories run git's detached auto maintenance, and the daemon can
still be working in a fixture's `objects/` directory when `afterEach` removes
it. Load widens the window. Nothing in the skill under test is at fault.

### The 30 s timeouts: measured, not reproduced

Per-test durations of this file under two concurrent full-suite runs (JSON
reporter, 3 rounds, load average 14 to 26) before the fix were p50 528 to 572 ms
and max 2,177 to 2,490 ms, with no test over 10 s. Nothing came near 30 s, so
there is no measurement showing the slow cases are pure cost against the budget.
The timeout was **not** raised. Removing the 571 detached processes per run
(about 10% of the file's git starts) reduces the load this file adds, but the
lane did not reproduce the timeout and does not claim to have fixed it.

## Fix

The file's `beforeEach` pointed `GIT_CONFIG_GLOBAL` at `/dev/null`. It now
points at a per-file gitconfig, created at module load and removed in
`afterAll`, that holds only:

```ini
[gc]
    auto = 0
    autoDetach = false
[maintenance]
    auto = false
[receive]
    autogc = false
```

The file stays isolated from the developer's config, because this file is the
whole global config. The two places that built their own git environment use it
too: the `firesHere` probe, and the global-config-hook test, which writes these
settings into the global file it substitutes.

Not used, per the human decision at CONFIRM: no `rmSync` `maxRetries`, no
retries, no skips, no weakened assertions, no raised timeout.

## Regression test (TDD)

`fixture git leaves nothing running behind it (#1772)` runs `makeSuite()` plus a
commit, push and fetch under `GIT_TRACE2_EVENT`. It asserts that the trace
contains `push/receive-pack` (a planted positive, so an empty trace cannot pass)
and that no `maintenance` or `gc` command started anywhere.

- With the fix reverted (`GIT_CONFIG_GLOBAL=/dev/null`) it fails and lists
  `commit/maintenance`, `push/receive-pack/maintenance` and `fetch/maintenance`.
- With the fix it passes. A traced run of the whole file records 5,164 git
  starts, 0 of them maintenance (5,735 and 571 before).

## Evidence: loaded runs

Load: 3 concurrent full `agents/skills` vitest runs per round (127 files, 4,465
tests), alongside another fleet lane on the same 10-core machine.

|                               | Full-suite runs | Runs with an unquarantine-trial failure   | Load avg (1 min) |
| ----------------------------- | --------------- | ----------------------------------------- | ---------------- |
| Before (origin/main 283bca6f) | 18              | 1 (ENOTEMPTY, `plain paths still settle`) | 14 to 55         |
| After (fix)                   | 30              | 0 (all 30 runs: 4,466 of 4,466 passed)    | 10 to 17         |

The before figure combines 12 runs of this harness (0 failures) and 6
load-generating runs of the duration harness (1 failure). The after rounds ran
at a lower load than the busiest before rounds, because the other lane was
quieter. If the fix changed nothing, 30 clean runs at the before rate of 1 in 18
would still happen about 18% of the time. The loaded runs corroborate the fix;
they do not prove it alone.

## Assumptions

- **Assumption:** git 2.54's auto maintenance can write in `objects/` after the
  command that spawned it returns. Shown here: the daemon outlives its parent
  (trace2), it locks in `objects/`, and a forced detached gc rewrote `objects/`
  after returning. The exact write that collides with `rmSync` (lock creation or
  a repack file) was not captured, because the window is sub-millisecond on an
  idle machine. The fix removes every such writer, whichever one it is.
- **Assumption:** the baseline rate is low (1 in 18 loaded runs here, 1 in 1 in
  the issue), so the after-run count is corroboration. The deterministic proof
  is the trace2 test: with 0 detached processes started, nothing is left to
  write after a test ends.
- **Deferrable:** four `ts/` suites also push to a local bare origin
  (`branch-prune`, `ledger-push-jobs`, `release-advance-latest`,
  `refresh-baseline-push-job`) and may share the race. None has a recorded
  flake. They are not changed here, to stay in scope.
