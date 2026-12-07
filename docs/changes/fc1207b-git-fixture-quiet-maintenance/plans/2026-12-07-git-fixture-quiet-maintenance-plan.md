# Plan: quiet fixture git in the ts/ git-fixture suites (#1852, #1802)

**Date:** 2026-12-07 | **Issues:** #1852, #1802 | **Fleet:** cicd-fleet, run
fc1207b | **Scope:** test-only, `ts/test/`

## Symptom (#1852)

On main `58f23571`, the push run of Quality & Integrity / `TS engine (pilot)`
(run 47894076722, attempt 1) failed all 9 tests in `ts/test/order-cli.test.ts`,
each inside `copyGitTemplate` in `beforeEach`:

```text
Error: ENOENT, No such file or directory '/tmp/canary-cli-CzP3Sx/.git/objects'   (syscall: cp)
Error: ENOENT: no such file or directory, lstat '/tmp/order-cli-tpl-BPTjca'       (tests 2-9)
```

Attempt 2 on the same SHA was green. `harness ci attribute-failure` was
inconclusive.

## Investigation (harness-debugging, root cause before fix)

At the CONFIRM gate the human chose to trace both hypotheses and fix only what
the trace confirms.

1. **The detached-maintenance race (#1802's shape) is confirmed for every
   git-fixture suite.** With git 2.54, a plain `git commit` under an empty
   global config starts `commit/maintenance`
   (`git maintenance run --auto --detach`). That process outlives the commit. A
   trace2 run of the eight suites, using a `git` PATH shim that sets
   `GIT_TRACE2_EVENT` so it reaches steps that build their own env, counted
   these background maintenance/gc starts per suite before the fix:

   | Suite                     | before                      | after          |
   | ------------------------- | --------------------------- | -------------- |
   | order-cli                 | 4                           | 0              |
   | rewind-replay             | 4                           | 0              |
   | rewind-render-cli         | 1                           | 0              |
   | branch-prune              | 83                          | 0              |
   | changelog-entry-check     | 8                           | 0              |
   | release-advance-latest    | 45                          | 0              |
   | refresh-baseline-push-job | 14                          | 0              |
   | ledger-push-jobs          | 24                          | 0              |
   | **all eight in one run**  | **183** of 1,584 git starts | **0** of 1,401 |

   In `order-cli`, `beforeAll` commits into the template, and `beforeEach` then
   `cpSync`s that template while the commit's detached maintenance can still be
   creating and removing files under `.git/objects` (`maintenance.lock`, packs).
   A file that `cp` listed and then lost gives exactly the first error above, an
   ENOENT under `.git/objects` with `syscall: cp`.

2. **The template root vanishing is NOT explained.** Tests 2-9 failed on `lstat`
   of the template ROOT. Auto maintenance only works inside `.git`, so it cannot
   remove the template directory. A static search found no other code that
   removes it: no test or script sweeps `os.tmpdir()`, no `rm -rf` under `/tmp`
   reaches it, the only remover is the file's own `afterAll`, and vitest runs
   with the default isolated forks pool. That half of #1852 stays open as a
   watch item.

## Fix (test-only)

- `ts/test/git-fixture-testkit.ts` gains `QUIET_GIT_CONFIG` (`gc.auto=0`,
  `gc.autoDetach=false`, `maintenance.auto=false`, `receive.autogc=false`, the
  #1795 config), `writeQuietGitConfig(path)` and `useQuietFixtureGit()`. The
  last one points `GIT_CONFIG_GLOBAL` at the quiet config for the whole test
  file and restores it afterwards. It has to be global config because git drops
  `-c` and `GIT_CONFIG_COUNT` for a local origin's receive-pack.
- All eight suites call `useQuietFixtureGit()` at the top level, before their
  template `beforeAll`.
- `refresh-baseline-push-job` and `ledger-push-jobs` run workflow steps with
  `HOME=<per-test dir>` and no inherited env, so they also write the quiet
  config as `$HOME/.gitconfig`. A step's `git config --global` then still lands
  in that test's own file.

No test is skipped, retried or loosened.

## Tests (written first)

In `ts/test/git-fixture-testkit.test.ts`:

- A positive control: a commit under an empty global config DOES start
  background maintenance. This proves the trace can see it.
- `writeQuietGitConfig`: a commit starts no maintenance or gc.
- `useQuietFixtureGit`: `GIT_CONFIG_GLOBAL` names a file holding exactly
  `QUIET_GIT_CONFIG` for the whole file.

The new tests ran red before the helpers existed (import failure) and green
after. The eight suites pass: 247 passed, 1 skipped.

## Not done, and why

- The template-root vanishing in #1852 is not fixed, because nothing confirmed a
  cause. It stays a watch item. A second sighting should record which other test
  files were running in parallel at that timestamp.
