---
number: 11
title: 'ADR 0011 — Required status checks are declared in the repository'
date: 2026-08-06
status: accepted
source: adr
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0011 — Required status checks are declared in the repository

**Status:** accepted **Date:** 2026-08-06 **Deciders:** Bri Stevenski
(maintainer) **Related:** #542; #540/#541 (the merge that exposed it); ADR 0010
(promote a check once its precision is known); #508 (no silent abstention)

## Context

`main`'s ruleset (16189198) contained no `required_status_checks` rule at all —
not a missing entry, the rule type was absent. Every check this repo runs was
advisory with respect to merging. The `pull_request` rule also carried
`required_approving_review_count: 0`, so the practical gate on `main` was "open
a PR, then merge it."

This surfaced on 2026-08-03: PR #540 was merged by auto-merge while its
`markdownlint` check was reporting `FAILURE`. Auto-merge fires once the
_required_ checks pass; with none required, it fires as soon as the PR exists.
`main` went red and stayed red until #541. `markdownlint` was not wrong — it
caught four real MD040/MD033 violations. It did its job and was overruled by
configuration.

The classic `branches/main/protection` endpoint returns
`404 Branch not protected`, because protection here is configured via a ruleset.
Anyone auditing through the old endpoint would conclude, wrongly, that nothing
is configured at all — which is how this survived as long as it did.

This is the shape #508 spent five waves eliminating from the CLI, one layer up.
There the question was _did the check examine anything_; here it is _can the
check stop anything_. A repository whose product thesis is that a green result
must be backed by a real denominator cannot have a merge gate that accepts any
result at all.

## Decision

**The required set is declared in `.github/required-checks.json`, and the GitHub
ruleset is a copy of it.**

Three parts:

1. **Required checks run unconditionally on `pull_request`.** A required check
   behind a `paths:` filter never reports on a PR outside those paths. GitHub
   shows it as "Expected — waiting for status" and the PR can never merge. So
   promoting a check and removing its path filter are one change, not two. Four
   workflows were unfiltered for this: `docs-lint`, `harness-architecture`,
   `harness-security`, `validate-plugin`.

   Note the trap in the obvious plan: #542's own proposal named `docs-lint`
   among the checks to promote, and `docs-lint` was path-filtered. Following it
   verbatim would have deadlocked every code-only PR — while fixing the gate.

2. **Every check-producing job is classified.** `required`, or `advisory` with a
   stated reason. `ts/test/workflow-false-green.test.ts` fails when a job is
   neither, so a new check cannot join the advisory pile by default. ADR 0010's
   rule holds: a check is promoted once its precision is known, and _that_ is a
   legitimate reason to stay advisory. "Nobody configured it" is not, and is
   what #542 was filed about.

3. **`required_approving_review_count` stays 0, as a decision.** This is a
   single-maintainer repo; raising it to 1 would mean self-approving every PR,
   which trains the exact reflex the gate exists to prevent. Recorded in the
   manifest so it stops reading as an unconfigured default. Revisit when a
   second maintainer joins.

   > **Amended by #1056.** The decision stands — the count is still 0, still
   > deliberate — but the framing above is incomplete, and the sentence "raising
   > it to 1 would mean self-approving every PR" now reads as if 0 were the
   > whole policy. The ruleset also carries
   > `require_extra_approval_for_unattributed_changes: true`, which was
   > unrecorded when this ADR was written. GitHub's "unattributed" means a
   > commit whose author or committer is not linked to a GitHub account; it is
   > not a synonym for agent- or bot-authored. Measured 2026-09-22, that flag
   > has not bound in practice: 24 of the 25 most recently merged PRs merged
   > with zero approvals, with `bypass_actors` empty, so it is a latent
   > protection rather than the everyday requirement. The effective policy and
   > its denominator live in `.github/required-checks.json` under `reviews`,
   > which is the record to read; this item is the historical decision.

### What stays advisory, and why

The `dogfood.yml` jobs run canary against canary. The lint jobs report findings
that #544 has not triaged. Promoting before the triage would block every PR on
findings nobody has confirmed are real — ADR 0010's case for waiting, exactly.
`Fleet health` and `Broken-main alarm` have a second reason: they report on
`main`'s run history, so their verdict is not a function of the change under
review.

`refresh-arch-baseline.yml` is not a gate at all. It triggers on
`pull_request: types: [labeled]` — an on-demand action a maintainer invokes.
Requiring it would deadlock every PR that is never labeled.

## Consequences

- A red `markdownlint`, `deps-and-validate`, `security`, `validate`, `harness`,
  `guardian`, `TS engine (pilot)`, `npm package`, `Skills (JS)`, or
  plugin-schema check now blocks the merge button. The #540 merge is no longer
  possible.
- Doc-only PRs pay for `deps-and-validate` and `security` (~2 min) that they
  previously skipped. Accepted: a gate that runs sometimes is a gate that
  reports "no opinion" and looks identical to "pass".
- The unfiltering also retires the #549 self-listing workaround on those
  triggers — a workflow that always runs cannot fail to gate its own file. The
  #549 invariant remains live for the path-filtered triggers that are left
  (`wiki-sync.yml` on push).
- Changing the required set means editing the manifest, which the test suite
  checks against the workflows. Applying it to the ruleset is still a manual
  `gh api` call; the manifest is what makes the drift visible.

## Applying the manifest to the ruleset

```bash
gh api repos/bop-clocktower/canary/rulesets/16189198 > /tmp/ruleset.json
# add a required_status_checks rule whose contexts match required-checks.json
gh api -X PUT repos/bop-clocktower/canary/rulesets/16189198 --input /tmp/ruleset.json
gh api repos/bop-clocktower/canary/rulesets/16189198 --jq '.rules[].type'

# ...and the fields the manifest only OBSERVES, which the line above misses:
gh api repos/bop-clocktower/canary/rulesets/16189198 \
  --jq '.rules[] | select(.type=="required_status_checks")
        | .parameters.strict_required_status_checks_policy'
```

The last lines are the verification, not the optimism: confirm
`required_status_checks` is present, **and** compare
`strict_required_status_checks_policy` against `mergePolicy.strict` in the
manifest, before calling this done.

The second command exists because the first was documented as sufficient and was
not. `strict` is set on the ruleset, never applied from the manifest, so for
that field the manifest is an observation rather than a declaration — and it
recorded `false` against a live `true` for three weeks (2026-08-12 to
2026-09-03) while `.rules[].type` kept reporting exactly what it was asked to. A
check that only asks whether a rule _exists_ cannot notice that its parameters
changed underneath.

## Consequences (addendum)

`strict_required_status_checks_policy` is **true**. A PR cannot merge until its
branch is up to date with `main`, which closes the #678 PR-time-vs-post-merge
gap and costs a re-run whenever `main` moves: every open PR goes stale, and
auto-merge waits rather than updating the branch, so `gh pr update-branch` is
part of landing any queued PR. No `merge_queue` rule is configured, which is the
feature that would remove that step.

## Code-owner review on the trust boundary (addendum, #1983)

A required check is only as trustworthy as the files that define it. On a
`pull_request` run GitHub executes the PR's own `.github/workflows/`, and the
ruleset requires 0 approvals, so a PR could rewrite a required job to `exit 0`
and report its own required context green. Pinning each context's
`integration_id` to the Actions app would not stop that, because the edited
workflow still runs as Actions.

So `.github/CODEOWNERS` owns `.github/workflows/`,
`.github/required-checks.json` and itself, and a **second** ruleset,
`codeowners`, requires code-owner review on `main`. It is separate from `main`
(16189198) on purpose:

- A ruleset's bypass list covers only that ruleset's rules. Repository admins
  and organization admins can bypass `codeowners` when merging a PR (both, in
  case admin comes through owning the organization rather than the repository),
  which a sole code owner needs, because GitHub never lets an author approve
  their own PR. The 13 required status checks stay in `main`, which still has an
  empty bypass list.
- `codeowners` requires **1 approval**. Code-owner review is an option of
  required reviews, and with `required_approving_review_count: 0` it enforces
  nothing. That was measured, not assumed: the ruleset was first created at 0,
  and PR #1990, which edits `.github/CODEOWNERS`, showed `reviewDecision: null`
  and merge state `CLEAN`, so it was mergeable with no review. At 1 it showed
  `REVIEW_REQUIRED` and `BLOCKED`.

**This amends decision 3.** `main` (16189198) still requires 0 approvals, but
the effective rule on `main` is now 1, through `codeowners`. A PR from someone
without admin, including a fork PR that edits a workflow, waits for an approval,
and for owned paths that approval must come from the code owner. Every PR the
maintainer, or an agent under the maintainer's account, opens merges through the
`codeowners` bypass (`gh pr merge --admin`), first used on #1991. Decision 3
warned against training a self-approval reflex. This trades that for a routine
bypass, chosen knowingly. The bypass covers only the review rule, so it never
lets a red or missing required check through.

```bash
gh api -X POST repos/bop-clocktower/canary/rulesets --input - <<'JSON'
{"name":"codeowners","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},
 "bypass_actors":[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"pull_request"},
   {"actor_id":1,"actor_type":"OrganizationAdmin","bypass_mode":"pull_request"}],
 "rules":[{"type":"pull_request","parameters":{"required_approving_review_count":1,
   "require_code_owner_review":true,"dismiss_stale_reviews_on_push":false,
   "require_last_push_approval":false,"required_review_thread_resolution":false}}]}
JSON
# verify: the new ruleset requires code-owner review, and main's bypass list is still empty
gh api repos/bop-clocktower/canary/rulesets --jq '.[] | "\(.id) \(.name)"'
gh api repos/bop-clocktower/canary/rulesets/30195401 --jq '[.bypass_actors[] | .actor_type]'
gh api repos/bop-clocktower/canary/rulesets/16189198 --jq '.bypass_actors'
# and that it BITES: on any open PR, reviewDecision must be REVIEW_REQUIRED
gh pr view <n> --json reviewDecision --jq .reviewDecision
```

This closes the direct path, editing the workflow or the required list. It does
not close the indirect one: a required job runs repo code (`scripts/`, `ts/`,
`agents/skills/`), and a PR can edit that code instead. Owning those paths would
put most of the repository behind review. That path is the ordinary
`pull_request` trust model, and the defence there is reading the diff.
`ts/test/codeowners.test.ts` pins the CODEOWNERS half; the ruleset half is a
live setting, checked by the commands above.

## Merge queue on `main` (addendum, 2026-12-22)

**Problem.** With `strict` true and no queue, PRs merged one at a time. Each
merge made every other open PR stale, and each of those needed
`gh pr update-branch` and a full CI cycle (about 5 to 9 minutes) before it could
merge.

**Rejected: turning `strict` off.** That reopens #678. The arch, entropy and
perf ratchets are absolute ceilings, so headroom is a shared budget. Two PRs
that are each green against `main` can land red together. #660 is the worked
example: its `harness` check passed, and the same commit failed `check-arch` on
`main`, which #663 then inherited.

**Decision.** Use a GitHub merge queue on `main`. The queue builds each entry on
top of `main` and every entry ahead of it, runs the required checks on that
combined commit (the `merge_group` event), and merges only a commit that passed.
That is the `strict` guarantee without the manual update step, and several PRs
can be in flight at once.

What the repository does for it:

- Every workflow that produces a required check triggers on
  `merge_group: types: [checks_requested]`, with no `paths:` filter. A required
  check that does not report there makes the entry wait out
  `check_response_timeout_minutes` and fail.
- `harness-quality.yml` runs its docs, entropy and perf merge-base deltas on
  `merge_group` too, against `merge_group.base_sha`. This is the reason for the
  queue: the ceilings and the deltas are measured on the combined tree.
- `guardian` has two producers, split by event. `guardian.yml` reports it on
  `pull_request` and holds `pull-requests: write` for its comments. The new
  `guardian-queue.yml` reports it on `merge_group` with `contents: read` and
  `actions: read` only, and posts nothing. Permissions cannot vary by event
  within one job, and queued code must not get a write token. `pr-check` reads
  `GITHUB_BASE_REF`, which is empty on `merge_group`, so the queue run passes an
  explicit `--diff merge_group.base_sha...HEAD`. The manifest names the second
  producer as `mergeGroupWorkflow`.
- The leak gate treats a queue commit like a fork PR head. It checks out
  `main`'s tip (a fixed ref, never `merge_group.base_sha`, which can be another
  unmerged entry), fetches the queue commit as data after a shape check, and
  scans its blobs. Its authorship range is `merge_group.base_sha..head_sha`,
  through `CANARY_AUTHOR_SCAN_RANGE`. The scanner withholds match details on
  every GitHub Actions run, since every log of this repo is public.
- No job that can run on `merge_group` holds a write scope, and only the leak
  gate reads a secret there.
- No `merge_group` run shares a concurrency group with another run, or can be
  cancelled by one. Groups fall back to `github.sha`, and `cancel-in-progress`
  is true only on `pull_request`.
- `ts/test/workflow-false-green.test.ts` fails on a required workflow without
  the trigger, and on a required job that reads a pull-request-only value
  (`github.event.pull_request.*`, `github.base_ref`, `github.head_ref`, or an
  `event_name == 'pull_request'` gate) with no `merge_group` fallback.

**Rule parameters** (intended, recorded as `mergePolicy.mergeQueue` in
`.github/required-checks.json`, which is observational: the ruleset wins):

| Parameter                           | Value      | Why                                                             |
| ----------------------------------- | ---------- | --------------------------------------------------------------- |
| `merge_method`                      | `SQUASH`   | The repo squash-merges.                                         |
| `grouping_strategy`                 | `ALLGREEN` | Every entry's own commit must pass, not just the group's head.  |
| `max_entries_to_build`              | 5          | Bounds parallel CI spend.                                       |
| `max_entries_to_merge`              | 5          | Lets a green group land together.                               |
| `min_entries_to_merge`              | 1          | A lone PR does not wait for company.                            |
| `min_entries_to_merge_wait_minutes` | 1          | Short wait to batch PRs that arrive together.                   |
| `check_response_timeout_minutes`    | 30         | Above the slowest required job, so a slow run is not a failure. |

`strict` stays **true**. The queue only merges commits it tested, so `strict`
costs nothing on the queue path and still guards any other path.

**How PRs land.** The maintainer's and agents' own PRs enter the queue with
`gh pr merge <N> --auto`, instead of merging with `--admin`. Do not run
`gh pr update-branch` first. `main` (16189198) has no bypass list, and must not
get one, so nothing jumps the queue.

**Repo settings this depends on**, which no file here can express:

1. The `merge_queue` rule on ruleset 16189198, with the parameters above.
2. Actions event policy 25882 (ADR 0023 addendum) allows `pull_request_target`
   and `push` for `leak-gate.yml`. It must allow `merge_group` too, or the leak
   gate's queue runs end in `startup_failure` and every entry times out.
3. Owner-applied mitigations for the privilege below (none is a substitute for
   review): the `VERCEL_*` secrets in the `Production` environment with a
   main-only deployment-branch policy; a `release` environment restricted to
   `v*` tags, which `release.yml`'s `publish` job now names, with the npm
   trusted publisher tied to that environment; and
   `dismiss_stale_reviews_on_push: true` on ruleset 30195401.

**Queuing a PR is privilege-equivalent to merging it.** A `merge_group` run
executes every workflow file in the queue commit as a base-repo event. Those
files come from the PR, so they can read any repository secret and declare write
permissions, whatever the files on `main` say. The repository's workflows are
written so that no job reachable on `merge_group` holds a write scope or a
secret other than the leak gate's, and `ts/test/workflow-false-green.test.ts`
pins that, but a queued PR can rewrite those files. So the control is review
before queuing: CODEOWNERS owns `/.github/workflows/`, ruleset 30195401 requires
the code owner's approval, and stale approvals are dismissed on push. No
environment or branch setting closes the gap for the leak gate's
`CANARY_PROPRIETARY_DENYLIST` (see ADR 0023's addendum). If a workflow-touching
PR is ever queued unreviewed, rotate that secret.

**Open question.** Ruleset 30195401 (`codeowners`) requires one code-owner
approval, with an admin bypass in `pull_request` mode. The maintainer cannot
approve their own PR, so own PRs have merged through that bypass. It is not
known whether a bypassed approval lets an own PR **enter** the queue, or whether
the queue treats the PR as unapproved. Test it on the first PR after the rule is
applied. If it blocks, the options are a second approver, or a different shape
for `codeowners`. Adding a bypass to `main` is not an option.

**Known limits.** `merge_group.base_sha` is the parent of the entry's commit:
`main`, or the commit of the entry ahead of it. So `guardian`'s
`base_sha...HEAD` diff is this entry's own change, judged on top of everything
ahead of it. The base-coverage artifact exists only for a `main` commit, so an
entry built on another entry falls back to the loud head-only notice. A queued
PR can come from a fork, so its code is treated as untrusted: no write token in
any job the repository's workflows run on `merge_group`, and the one secret only
behind the leak gate's data-only scan. That holds only for workflow files a
reviewer has read (see the privilege note above).

```bash
# verify, after applying the rule
gh api repos/bop-clocktower/canary/rulesets/16189198 \
  --jq '.rules[] | select(.type=="merge_queue") | .parameters'
gh api repos/bop-clocktower/canary/rulesets/16189198 --jq '.bypass_actors'
```

## The site build is required (addendum, 2026-12-31)

`product site builds` was advisory because it ran only on PRs that touched the
site. PR #2186 updated Astro to a version that needs a newer Node than `.nvmrc`
pins. The check failed on that PR, the PR merged anyway, and the next site
deploy failed for the same reason.

The check now runs on every PR and is the 14th required check. Before this, its
last 12 runs took under 90 seconds each. The three that failed were all
dependency updates, and we know of no false alarm.

**Cost.** Every PR and every queue entry installs and builds the site, so an npm
registry outage can now hold up a PR that doesn't touch it. The install retries
through `scripts/retry-fetch.mjs`, like the other required jobs.

## Fewer runs per change (addendum, 2026-12-31)

CI repeated work without adding a signal. Three changes to the rules above:

1. **`deps-and-validate` is gone.** `security` already ran the same two
   commands, `harness check-deps` and `harness validate`, on every PR. The
   required set is 13 checks. The weekly sweep moved to `harness-security.yml`.
2. **`harness`, `validate` and `Skills (JS)` no longer run on push to `main`.**
   The queue merges the exact commit it tested, so the push run repeated the
   same check on the same SHA. They still run on every PR and every queue entry.
   They are listed under `queueTested` in `.github/required-checks.json`.
3. **`Fleet health` runs on push only, and the branch-prune dry run runs
   weekly.** Neither gives a verdict about a PR's diff.

**What we give up.** A push run was a second look at `main`. If someone adds a
bypass actor to the ruleset, a commit can land that the queue never tested, and
these three checks will not catch it afterwards. Put the push runs back before
adding a bypass. No offline test can see `bypass_actors`.
