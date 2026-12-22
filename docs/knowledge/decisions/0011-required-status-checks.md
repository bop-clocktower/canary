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

The five `dogfood.yml` jobs run canary against canary and report against a
409-finding baseline that #544 has not triaged. Promoting before the triage
would block every PR on findings nobody has confirmed are real — ADR 0010's case
for waiting, exactly. `Fleet health` has a second reason: it reports on
accumulated run history, so its verdict is not a function of the change under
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
