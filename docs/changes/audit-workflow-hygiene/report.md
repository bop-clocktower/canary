# CI workflow hygiene across canary

This audit reads code, runs probes, and changes no workflow or code. It looks
for workflow defects of three kinds:

- defects that can make CI lie: a false green, a required check that can skip or
  never report, a swallowed error;
- defects that waste minutes;
- defects that widen the blast radius: token scope, untrusted triggers, unpinned
  tools.

Measured on canary `origin/main` at `afc32a34` on 2026-12-22, with harness CLI
14.1.1 and Node 22.23.2. Paths are relative to the repo root. `file:line` refers
to `.github/workflows/<file>` unless a path says otherwise.

## Summary

- **Assessed 20 of 20 workflow files.** The repo has no `.github/actions/`
  directory and no reusable (`workflow_call`) workflow, so 20 is the whole
  surface.
- **No finding makes a required check lie.** All 13 required contexts in
  `.github/required-checks.json` match ruleset 16189198 exactly (13 = 13, strict
  on). Each one is produced by exactly one job. None of those jobs is
  path-filtered or has a job-level `if:`. Every PR-triggered job is classified
  as required or advisory, and every advisory entry is still produced by a live
  job.
- **The false-green guards from earlier work still hold.** #548, #549, #588,
  #634, #678, #718, #1427 and #1750 are each pinned by a test in
  `ts/test/workflow-*.test.ts`, and #1942 by
  `ts/test/security-scan-fail-on-empty.test.ts`. On every `|| true`, `set +e`
  and `continue-on-error` I read, the exit code is either re-checked or
  explained next to it. One live probe backs this: on `main`, the `Skills (JS)`
  duration ratchet reported
  `0 regression(s) over 30 tracked test(s) actually checked`. It did not abstain
  to green.
- **Supply chain: `uses:` is closed, and run-time tools are not.**
  - 96 of 96 remote actions are SHA-pinned, and Dependabot keeps those pins
    current.
  - Four tools float: `npm@^11.5.1` inside the publish job, which holds
    `id-token: write`; `ajv-cli@5` and `mermaid-cli@11` in two required checks;
    and `pytest>=8` in two more.
  - Four exact pins (markdownlint, actionlint, vercel, Python) are invisible to
    Dependabot, alongside the Playwright pin #1920 already tracks.
  - All of this is in **#1977**.
- **One gate fails to fire when it should.** `browser-e2e.yml`'s path filter
  leaves out the files its suite depends on. PR #1881 bumped the skills
  dependencies and got no real-browser run (**#1978**).
- **Minutes.**
  - 8 of the 13 PR-triggered workflows never cancel a superseded run.
  - 12 of the 15 `npm ci` jobs restore no npm cache.
  - Both are in **#1979**.
- **Filed:** 3 issues. 2 are labelled `bug` (one also `route:security`), and 1
  is `chore`. Nothing was re-filed: script injection is audit 3's
  ([report](../audit-output-sinks/report.md), #1957, #1958), and the guardian
  token posture is #1708.

## What `harness:workflow-audit` reported

| Measure                     | Value                                                                                                                                                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invocation                  | `harness skill run harness-workflow-audit --path .` (CLI 14.1.1), and the `harness:workflow-audit` skill                                                                                                                                                        |
| Exit code                   | 0                                                                                                                                                                                                                                                               |
| Workflow files it read      | **0**                                                                                                                                                                                                                                                           |
| Findings it emitted         | **0**                                                                                                                                                                                                                                                           |
| What it printed             | The skill's own `SKILL.md`: four phases (inventory, mechanical, judgment, report) and checks M1 to M6 and J1 to J4, as instructions                                                                                                                             |
| Verdict on the instrument   | **An abstention that exits 0.** The skill is a procedure with no engine behind it. Its "mechanical, deterministic" phase is prose for the agent to carry out, and the command reports success having inspected nothing                                          |
| Upstream                    | Already filed as [harness#1308](https://github.com/Intense-Visions/harness-engineering/issues/1308) ("harness skill run does not execute skills"). Cited, not re-filed                                                                                          |
| What this audit did with it | Followed its process by hand, check by check, over all 20 files. Its taxonomy is in the coverage table as M1-M6 and J1-J4, and the brief's extra classes are added. The skill's own denominator stays 0, and this report does not count its checks as run by it |

## Coverage

`✓` means checked with nothing new found. A number means a filed issue. `n/a`
means the check does not apply (no trigger, push or filter of that kind).

| Workflow                    | M1 path filter | M2 perms | M3/SC pinning | M4 push-back & concurrency | M5 secrets | M6 dead refs | J1 injection | J2 gates | J4 fork PR | False-green shapes | Timeouts & Node | Required-check integrity |
| --------------------------- | -------------- | -------- | ------------- | -------------------------- | ---------- | ------------ | ------------ | -------- | ---------- | ------------------ | --------------- | ------------------------ |
| `arch-snapshot.yml`         | n/a            | ✓        | ✓             | ✓                          | n/a        | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `batwoman.yml`              | n/a            | ✓        | ✓             | n/a                        | ✓          | ✓            | audit 3      | ✓        | n/a        | ✓ (advisory)       | ✓               | n/a                      |
| `browser-e2e.yml`           | **#1978**      | ✓        | #1920         | ✓                          | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | advisory                 |
| `changelog-entry.yml`       | n/a            | ✓        | ✓             | #1979                      | n/a        | ✓            | #1957        | ✓        | ✓          | ✓ (advisory)       | ✓               | advisory                 |
| `docs-lint.yml`             | n/a            | ✓        | **#1977**     | #1979                      | n/a        | ✓            | #1958        | ✓        | ✓          | ✓                  | ✓               | ✓                        |
| `dogfood.yml`               | n/a            | ✓        | ✓             | #1979                      | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | advisory                 |
| `guardian-precision.yml`    | n/a            | ✓        | ✓             | n/a                        | n/a        | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `guardian.yml`              | n/a            | #1708    | ✓             | ✓                          | n/a        | ✓            | #1956        | ✓        | ✓          | ADR 0049, #1757    | ✓               | ✓                        |
| `harness-architecture.yml`  | n/a            | ✓        | ✓             | #1979                      | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | ✓                        |
| `harness-quality.yml`       | n/a            | ✓        | **#1977**     | #1979                      | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | ✓                        |
| `harness-security.yml`      | n/a            | ✓        | ✓             | ✓ / #1979                  | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | ✓                        |
| `harness.yml`               | n/a            | ✓        | ✓             | ✓                          | n/a        | ✓            | #1958        | ✓        | ✓          | ✓                  | ✓               | ✓ (see I4)               |
| `leak-gate.yml`             | n/a            | ✓        | ✓             | ✓                          | ✓          | ✓            | #1957        | ✓        | ✓          | ✓                  | ✓               | ✓                        |
| `refresh-arch-baseline.yml` | n/a            | ✓        | ✓             | ✓ (#1540)                  | n/a        | ✓            | #1958        | ✓        | ✓          | ✓                  | ✓               | advisory                 |
| `release.yml`               | n/a            | ✓        | **#1977**     | ✓                          | ✓          | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `schedule-watchdog.yml`     | n/a            | ✓        | ✓             | ✓                          | n/a        | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `site-deploy.yml`           | n/a            | ✓        | **#1977**     | ✓                          | ✓          | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `validate-plugin.yml`       | n/a            | ✓        | **#1977**     | #1979                      | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | ✓ (see I4)               |
| `wiki-sync.yml`             | ✓              | ✓        | ✓             | ✓                          | ✓          | ✓            | audit 3      | ✓        | n/a        | ✓                  | ✓               | n/a                      |
| `workflow-lint.yml`         | n/a            | ✓        | **#1977**     | #1979                      | n/a        | ✓            | audit 3      | ✓        | ✓          | ✓                  | ✓               | advisory                 |
| **Assessed**                | **20/20**      | 20/20    | 20/20         | 20/20                      | 20/20      | 20/20        | 20/20        | 20/20    | 20/20      | 20/20              | 20/20           | 20/20                    |

The denominators behind the table:

| Probe                                                                | Count                                                                                                                                   |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `paths:` globs resolved against `git ls-files` (M1)                  | 10 of 10 match at least one tracked file. browser-e2e has 8 globs, each used for both PR and push, and wiki-sync has 2. No dead trigger |
| Workflows with a top-level `permissions:` block (M2)                 | 20/20. Only `wiki-sync.yml` grants `contents: write` at the top, which the #1426 allowlist test permits                                 |
| Remote `uses:` pinned to a 40-hex SHA (M3)                           | 96/96. One third-party action (`softprops/action-gh-release`), and it is pinned                                                         |
| Jobs with `timeout-minutes` (#1750)                                  | 40/40                                                                                                                                   |
| `setup-node` steps on `.nvmrc` (#1428)                               | 32 of 33. The other one is `dogfood.yml` `node-floor`, which sets an unsupported version on purpose                                     |
| Workflow-referenced script paths that exist (M6)                     | 29/29. One more mention, `scripts/dogfood-record-run.mjs` at `dogfood.yml:368`, is a history comment, not a call                        |
| `actions/checkout` with `persist-credentials: false`                 | 3/41. Every other checkout persists a `contents: read` token, except `guardian.yml`, where it is `pull-requests: write` (#1708)         |
| `pull_request_target` / `workflow_run` / `secrets: inherit`          | 1 / 0 / 0. The one is `leak-gate.yml`, which never checks out the head (ADR 0023)                                                       |
| `run:` lines with a pipe and no `pipefail` (default `bash -e`)       | 11, all read. Every one re-checks its result: a semver regex, `ERR` sentinels, `cmp`, or `jq -e`                                        |
| Latest `actionlint` on `main` (`workflow-lint.yml`, run 50989963673) | success, with no findings printed, at `afc32a34`. `actionlint` is not installed locally, so this run is the evidence                    |

## Severity table

| Sev     | Finding                                                                                                                                                                                                                                    | `file:line`                                                                                                                                                                  | Class                          | Evidence                                                                                                                                                                                                                         | Issue                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Medium  | `npm install -g npm@^11.5.1` floats inside the job that holds `id-token: write` (npm trusted publishing) and `contents: write`                                                                                                             | `release.yml:100`                                                                                                                                                            | Supply chain                   | By code: a caret range, re-resolved on every tag push, in the credentialed job                                                                                                                                                   | #1977                                                                                                  |
| Medium  | Required checks fetch floating majors: `ajv-cli@5` and `@mermaid-js/mermaid-cli@11`. `pytest>=8` lands in two more, and has no Dependabot `pip` entry                                                                                      | `validate-plugin.yml:32`; `docs-lint.yml:88`; `requirements-dev.txt:12` via `harness-quality.yml:422`, `:501`                                                                | Supply chain                   | By code. markdownlint, beside them, was pinned exactly by #1750, and `workflow-supply-chain.test.ts` checks only that one                                                                                                        | #1977                                                                                                  |
| Low     | Exact pins that Dependabot cannot read: markdownlint-cli 0.50.1, actionlint 1.7.12, vercel 69.5.1, Python 3.11 (three literals). The Playwright pin is the same shape                                                                      | `docs-lint.yml:33`; `workflow-lint.yml:37`; `site-deploy.yml:213`; `harness-quality.yml:419`, `:496`, `site-deploy.yml:50`; `browser-e2e.yml:68`, `site-deploy.yml:108`      | Supply chain                   | `dependabot.yml` covers npm in 3 directories plus `github-actions`. None of these strings is a manifest Dependabot reads                                                                                                         | #1977 (Playwright: #1920)                                                                              |
| Low     | `browser-e2e` skips on changes to its own inputs: `agents/skills/package*.json`, `lib/contracts/document.mjs`, `lib/parse-args.mjs` and `lib/is-main.mjs` (spawned through `canary-barda/scripts/cli.mjs`), and `scripts/retry-fetch.mjs`  | `browser-e2e.yml:34-56`                                                                                                                                                      | Gate never fires               | PR #1881 (`5c78e7bc…`) bumped the skills dependencies after the workflow existed. `gh run list --workflow browser-e2e.yml --commit <full sha>` is `[]`, and its check rollup has 28 checks with no `browser-e2e (real Chromium)` | #1978                                                                                                  |
| Low     | 8 of 13 PR-triggered workflows have no `concurrency:` group, so 19 jobs per push run to the end on a superseded SHA                                                                                                                        | `harness-quality.yml`, `dogfood.yml`, `docs-lint.yml`, `harness-security.yml`, `harness-architecture.yml`, `validate-plugin.yml`, `workflow-lint.yml`, `changelog-entry.yml` | Hygiene (minutes)              | On #1909 and #1907, `harness.yml` cancelled 1 overlapping run each. On the same pushes, `harness-quality.yml` and `dogfood.yml` ran 4/4 and 3/3, with 0 cancelled                                                                | #1979                                                                                                  |
| Low     | 12 of 15 `npm ci` jobs restore no npm cache, and 10 of them run on every PR push                                                                                                                                                           | e.g. `dogfood.yml:45`, `guardian.yml:25`, `harness-quality.yml:426`                                                                                                          | Hygiene (minutes, flake)       | Counted by parsing every job. Only `batwoman`, `browser-e2e` and `release publish` set `cache:`                                                                                                                                  | #1979                                                                                                  |
| Info    | `release.yml` `publish` restores a setup-node npm cache in the `id-token: write` job                                                                                                                                                       | `release.yml:79`                                                                                                                                                             | Supply chain (cache poisoning) | The key hashes a lockfile pair that no other workflow caches, so no PR or `main` run writes the entry. A decision is asked for in #1977                                                                                          | #1977                                                                                                  |
| Info I1 | `harness:workflow-audit` exits 0 having read 0 files                                                                                                                                                                                       | harness CLI 14.1.1                                                                                                                                                           | Tooling abstention             | See the section above                                                                                                                                                                                                            | harness#1308                                                                                           |
| Info I2 | Required contexts carry no `integration_id`. Each `pull_request` check runs the PR's own copy of its workflow, and with 0 required approvals a PR can weaken its own gate. `leak-gate.yml` avoids this by running on `pull_request_target` | ruleset 16189198; `.github/required-checks.json` `reviews`                                                                                                                   | Required-check integrity       | `gh api repos/…/rulesets/16189198` shows `integration_id: null` on all 13. The 0 approvals is a recorded, deliberate single-maintainer posture (#542 step 4, #1056)                                                              | not filed: needs a human decision (pin the Actions app id, or add CODEOWNERS for `.github/workflows/`) |
| Info I3 | `guardian` persists a `pull-requests: write` token in `.git/config` while it runs the PR's tests                                                                                                                                           | `guardian.yml:7`, `:16`, `:45`                                                                                                                                               | Permissions                    | Same-repo PRs only. A fork PR gets a read-only token                                                                                                                                                                             | #1708 (known)                                                                                          |
| Info I4 | `harness.yml` and `validate-plugin.yml` run `pull_request` only for `branches: [main]`. A stacked PR retargeted to `main` fires `edited`, which neither listens for, so 2 required contexts are missing until the next push                | `harness.yml:6-7`; `validate-plugin.yml:10-11`                                                                                                                               | Required-check integrity       | Reasoning trace. Strict mode forces an update-branch push after the parent merges, and that push fires `synchronize`, so the gap closes before a merge is possible. It stalls; it does not false-green                           | not filed                                                                                              |
| Info I5 | `fork-policy.yml` is still registered as an `active` workflow (id 274973260), but the file is not in the tree                                                                                                                              | Actions workflow registry                                                                                                                                                    | Dead workflow                  | `gh api repos/…/actions/workflows`. Harmless: a workflow with no file cannot run                                                                                                                                                 | not filed                                                                                              |
| Info I6 | The required `guardian` check stays green when it abstains                                                                                                                                                                                 | `guardian.yml:162-169`                                                                                                                                                       | False-green shape              | Decided in ADR 0049. It annotates loudly                                                                                                                                                                                         | #1757 (open decision)                                                                                  |

Script injection (CWE-78/94) was not redone. Audit 3 found 0 in all 20
workflows, and filed the workflow-adjacent output sinks as #1957 and #1958.

## Required-checks reconciliation

All 13 required contexts match between `.github/required-checks.json`, ruleset
16189198 (read live, strict `true`) and the workflow YAML.

| Required context                         | Producing job                                  | Path-filtered? | Can skip on a PR?                                                                                                          |
| ---------------------------------------- | ---------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `validate`                               | `harness-quality.yml` `validate`               | no             | no. Each gate step is `!cancelled()` plus a CLI-resolved guard, and a failed resolve fails the job                         |
| `TS engine (pilot)`                      | `harness-quality.yml` `ts-validate`            | no             | no                                                                                                                         |
| `npm package`                            | `harness-quality.yml` `npm-validate`           | no             | no                                                                                                                         |
| `Skills (JS)`                            | `harness-quality.yml` `skills-validate`        | no             | no. The duration ratchet's exit 3 goes green with a warning. On `main` it checked 30 tests and did not abstain             |
| `harness`                                | `harness.yml` `harness`                        | no             | no on PRs to `main`. See I4 for a retargeted stacked PR                                                                    |
| `guardian`                               | `guardian.yml` `guardian`                      | no             | no. An abstention exits 0 (ADR 0049, I6)                                                                                   |
| `markdownlint`                           | `docs-lint.yml` `markdownlint`                 | no             | no                                                                                                                         |
| `Code fences open and close correctly`   | `docs-lint.yml` `fences`                       | no             | no                                                                                                                         |
| `Wiki diagrams render`                   | `docs-lint.yml` `mermaid`                      | no             | no. Zero charts found is an error                                                                                          |
| `No removed-symbol or proprietary leaks` | `leak-gate.yml` `removed-symbols`              | no             | Only an `edited` event on a closed PR whose head no open PR contains. Gated per step, so the context still reports (#1582) |
| `deps-and-validate`                      | `harness-architecture.yml` `deps-and-validate` | no             | no                                                                                                                         |
| `security`                               | `harness-security.yml` `security`              | no             | no. Since #1942, `--fail-on-empty` turns a 0-file scan red                                                                 |
| `Validate plugin.json against schema`    | `validate-plugin.yml` `validate`               | no             | no on PRs to `main` (I4)                                                                                                   |

No two jobs produce the same required context. The only duplicated job name is
`push`, from `arch-snapshot.yml` and `refresh-arch-baseline.yml`. It is
advisory, and `arch-snapshot.yml` never runs on a PR. Each of the 16 advisory
entries is produced by a live job. No PR-triggered job is left unclassified.

## Doc drift and testing gaps

- **AGENTS.md "Supply-chain invariants hold for every workflow (#1750, #1267)"**
  is true for `uses:` only. Its last bullet ("`docs-lint.yml` runs an exact
  `markdownlint-cli` version") reads as if run-time tools were handled. Three
  other `npx`/`npm install -g` fetches float (#1977).
- **`ts/test/workflow-supply-chain.test.ts`** pins one tool version
  (markdownlint), not the class. There is no test for "every
  `npx --yes <pkg>@<ver>` is exact".
- **`ts/test/dependabot-ecosystems.test.ts` (#752)** requires an entry for every
  directory with an npm lockfile. It does not look at `requirements-dev.txt`,
  which arrived later (#1239).
- **No test ties a `paths:` filter to the files its job uses.** #549's test
  checks only that a filtered workflow lists its own file. That is the gap #1978
  fell through.
- **`ts/test/workflow-hygiene.test.ts` (#1427)** asserts that the required
  `security` job has no concurrency group of any kind. Its reason covers only a
  static group. As written, it would also block the per-PR fix in #1979.
- **ADR 0032**
  (`docs/knowledge/decisions/0032-single-os-ci-accepted-deliberately.md:122`)
  counts "15 workflows". There are now 20. It is a point-in-time record, so this
  is noted, not filed.
- **`harness:workflow-audit` claims a "mechanical, deterministic" phase that no
  code performs** (I1, harness#1308). A run that composes it into
  `harness:audit` and counts its findings gets a zero that means "not run".

## Filed issues

| Issue                                                         | Sev    | Labels                  | Title                                                                                                                          |
| ------------------------------------------------------------- | ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [#1977](https://github.com/bop-clocktower/canary/issues/1977) | Medium | `bug`, `route:security` | fix(ci): registry tools run at floating or Dependabot-invisible versions in release.yml and six other workflows                |
| [#1978](https://github.com/bop-clocktower/canary/issues/1978) | Low    | `bug`                   | fix(ci): path filter misses the suite's own dependencies in browser-e2e.yml                                                    |
| [#1979](https://github.com/bop-clocktower/canary/issues/1979) | Low    | `chore`                 | chore(ci): superseded PR runs never cancel and npm installs are uncached in harness-quality.yml, dogfood.yml and ten more jobs |

### Already known (cited, not re-filed)

| Issue                                                                              | What it covers                                                    |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [#1920](https://github.com/bop-clocktower/canary/issues/1920)                      | `PLAYWRIGHT_VERSION` env pin, invisible to Dependabot             |
| [#1957](https://github.com/bop-clocktower/canary/issues/1957), #1958               | Workflow-adjacent output sinks (audit 3)                          |
| [#1708](https://github.com/bop-clocktower/canary/issues/1708)                      | Guardian posts from a job that runs PR code                       |
| [#1757](https://github.com/bop-clocktower/canary/issues/1757)                      | Whether the required guardian check should fail when it abstains  |
| [#1540](https://github.com/bop-clocktower/canary/issues/1540)                      | `refresh-arch-baseline.yml` label-cancel and detector blind spots |
| [harness#1308](https://github.com/Intense-Visions/harness-engineering/issues/1308) | `harness skill run` prints a skill and does not execute it        |
