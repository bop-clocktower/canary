---
name: review-and-merge
version: '2.0.0'
description: >-
  Review a finished change before it is pushed, then merge it: run a correctness
  and an adversarial reviewer on the diff plus the checks that fit it, resolve
  every confirmed finding with a regression test, then commit, open a PR, and
  squash-merge while watching CI to green. Merges only when the user asked for a
  merge; otherwise it stops at the open PR. Use this whenever an implemented,
  locally-green change on a feature branch is ready for a PR or a merge — when
  the user says ship it, or review resolve commit push pr merge, or get this
  merged when it is green, or take it the rest of the way, or right after you
  finish implementing a feature or fix and the next step is integration. It
  bakes in this repo's conventions (no co-author trailer, squash merge,
  prettier, exclude local IDE churn, update the roadmap). NOT for writing the
  implementation itself, and NOT a substitute for finishing the work — the
  change must already exist and pass tests locally before the gate runs.
---

# Review and merge

The last mile of a change is where quality is won or lost: a plausible-looking
diff merges, and the bug nobody looked for ships with it. This skill is the
**review gate** — the disciplined path from "the code is written and tests pass"
to "it's merged on `main` with CI green." Its spine is a real adversarial review
_before_ the push, not after, because a defect caught there costs no CI run and
no second look from a reviewer.

It is not a code generator. It assumes the change already exists on a feature
branch and passes the suite locally. Its job is to pressure-test that change,
resolve what the pressure surfaces, and integrate it under this repo's
conventions without you having to re-remember them each time.

## When this fires vs. when it doesn't

Use it when the work is **done and green** and the remaining verb is "ship",
"merge", "PR it", "take it home". Do **not** use it to do the implementation, to
merge something whose tests you haven't run, or to force a merge past a failing
gate. If the change isn't on a branch yet, make the branch first (see
[AGENTS.md](../../../../AGENTS.md) branch hygiene) — never ship from `main`.

**Merge only when the user asked for a merge.** Otherwise run phases 1 to 4 and
stop at the open PR. Finishing a feature or a fix is not a request to merge. A
change to docs, comments or copy alone needs its linters, not the review in
phase 1. Skills and agent prompts are Markdown too, but they change behavior, so
review them.

## Preconditions (verify before starting)

- On a feature branch, not `main` (`git branch --show-current`).
- The change is implemented and the relevant suite + lint pass locally. If you
  can't confirm that, stop and run them — the gate reviews a _finished_ change.
- The change is committed on the branch, following the rules in phase 3, but
  **not pushed**. The reviewers and checks compare `origin/main...HEAD`, so they
  miss anything uncommitted. If a tool says the tree is dirty, commit the work.
  Never discard, stash or reset it.
- `git fetch origin` first, then know your diff base (`origin/main...`). Other
  sessions may be active on this repo; trust the remote, not stale local state.
- The two reviewer agents (`harness-code-reviewer`,
  `harness-adversarial-reviewer`) come from the harness-claude plugin or from
  `harness generate-agent-definitions --global`, not from the canary plugin,
  which registers only its own `agents/*.md` (#1204).

## The pipeline

Five phases. Do them in order; each depends on the last. Track them as todos so
none is silently skipped.

### 1 · Review — two independent reviewers, in parallel, on the diff

Spawn **two** review subagents in the _same_ turn so they run concurrently, each
scoped to the actual change (not the whole repo):

- a **correctness/design** pass — `harness-code-reviewer` — hunting real bugs,
  broken contracts, and inconsistencies;
- an **adversarial** pass — `harness-adversarial-reviewer` — constructing
  failure scenarios: assumption violations, composition failures across _all_
  callers of anything you changed, and blind spots in new guards or tests.

Give each reviewer the diff command (`git diff origin/main...HEAD`), the
changed-file list, the design intent, and the specific risk areas you already
suspect (a contract change? a new parser? an import cycle?). Ask for **confirmed
findings with a concrete failure scenario** (specific input/state → bad
outcome), ranked by severity — not style nits.

Why two, why adversarial, why before the push: a single reviewer rubber-stamps;
two independent ones that disagree surface the real seam. The adversarial lens
is the one that asks "who _else_ calls this?" — the question that catches the
regression your own change introduced in a caller you weren't looking at. (This
is not hypothetical; it is the failure mode this gate exists to catch.)

If the `harness-code-review` pipeline (the `/harness code-review` skill) is
available and you prefer it, it can stand in for the correctness pass — but keep
a distinct adversarial pass alongside it. Wait for both to report before editing
anything, so you resolve in one pass and don't edit files a reviewer is still
reading.

**Then add the checks that fit the diff.** Two reviewers reading code miss what
only running a check, or looking at the page, will show.

When tests changed, or the change relies on new ones, run canary's own checks
from the repo root. Build `ts/` first, because `canary.js` runs the built copy:

```bash
node ts/bin/canary.js check --base origin/main <test-dir>
node agents/skills/claude-code/cassandra/scripts/cli.mjs --strict -- <changed-test-files>
node agents/skills/claude-code/blackhawk/scripts/cli.mjs ts/test ts/src agents/skills/test \
  npm/scripts/__tests__ site/e2e --strict
node agents/skills/claude-code/savant/scripts/cli.mjs ts/test ts/src agents/skills/test \
  npm/scripts/__tests__ site/e2e --strict
git diff origin/main...HEAD > <scratch-dir>/pr.diff
node agents/skills/claude-code/katana/scripts/cli.mjs --diff-file <scratch-dir>/pr.diff --no-write --strict
```

`canary check` takes one folder, so run it once per test folder. Account for
every deletion katana lists, even when it exits 0: this repo has no
critical-areas data, so katana records deletions here but never alarms.

Once both reviewers have reported, break the changed code on purpose, one line
at a time, and confirm that a test fails each time. Copy the file first and
restore it from the copy: `git checkout` would also discard uncommitted work.
Check that each edit really applied. A break that no test notices is a finding.

When something people look at changed (a page, a report, a component), run
`/harness:design-craft` in critique mode on it, and open the page at desktop and
phone widths.

A check that looked at nothing, or could not run, has not passed. Say so in the
PR.

### 2 · Resolve — fix confirmed findings, each with a regression test

For every **confirmed** finding, fix it and add a test that would have caught
it. A fix without a regression test is a fix that silently comes back. Rank by
severity and resolve top-down.

You do not have to accept every finding — but rejecting one is a technical
judgment you must be able to defend, not a convenience. When you skip a finding,
say why (e.g. "pre-existing, out of scope"; "the quadrant is empty and pinned by
an invariant test"). When a reviewer independently confirms another reviewer's
finding, treat that convergence as strong signal it's real.

Check the new tests too: run `canary check` and cassandra on them, and confirm
that each one fails without its fix.

Then re-run the affected suite **and** the full suite + lint. Green here is the
gate for phase 3 — a partial run is not confirmation.

### 3 · Commit — stage the change only, format, no co-author trailer

These rules apply to the commit made before the review and to the fixes after
it. Commit the fixes on top; the squash merge combines them.

- **Stage precisely.** Add only the files that belong to this change. This repo
  often carries local IDE/agent churn (`.claude/settings.json`, `.gitignore`,
  editor caches) that is _not_ yours to commit — exclude it explicitly and
  double-check `git status` before committing.
- **Format first.** Run `npx prettier --write` on any changed `*.md` / `*.yaml`
  / `*.ts` _before_ committing. Prettier is a **CI** gate here
  (`npm run format:check` in `harness-quality.yml`), so an unformatted diff
  commits fine but fails CI _after_ you push — format now to avoid the red
  round-trip. (The pre-commit hook itself runs the roadmap-comment guard,
  **markdownlint** on staged `.md`, and the security-ledger refresh — not
  prettier.) Watch for prettier mangling inline code in prose (e.g. `foo(bar)` →
  `foo (bar)`); reword to avoid a paren at a wrap boundary if it does.
- **Doc drift + roadmap.** Before committing, check whether the change made any
  doc stale, and update `docs/roadmap.md` (mark the item done, with a summary of
  what shipped and any reviewed-and-resolved findings). Shipping code with a
  stale roadmap is drift this project specifically tracks.
- **Commit message:** conventional (`feat(scope): …`), imperative subject, body
  explaining the _why_ and the review outcome. **No `Co-Authored-By` trailer** —
  this project's standing preference. Let the pre-commit hooks run.

### 4 · PR — push and open with a structured body

`git push -u origin <branch>`, then `gh pr create --base main` with a body that
states **What / How / Review (findings resolved) / Tests**. The review section
is the honest part — name the findings the gate caught and how they were fixed.
Search for a PR template in `.github/` first and honor it if present.

### 5 · Merge — only if asked, then watch CI, sync, and prune

If the user has not asked for a merge, stop here and hand over the PR.

`gh pr merge <n> --squash --auto --delete-branch` (this repo squashes).
Repo-level auto-merge is enabled (`allow_auto_merge: true`) and there are 13
required status checks, with `strict_required_status_checks_policy: true` on
ruleset 16189198 — so a PR cannot merge until its branch is up to date with
`main` and every required check is green. `--auto` is therefore the right
default: it lands the PR the moment both hold.

**With the merge queue on** (ADR 0011 addendum, 2026-12-22 — confirm with
`gh api repos/bop-clocktower/canary/rulesets/16189198 --jq '.rules[].type'`
listing `merge_queue`), `--auto` puts the PR in the queue once its own checks
are green. The queue re-runs the required checks on `main` plus every entry
ahead of it and merges only what passes, so there is nothing to update by hand
and several PRs can be queued at once. Do not `gh pr update-branch` and do not
`--admin` to jump the queue: `main` has no bypass list, and the queue is what
keeps the absolute ratchets honest when PRs land together. A PR that drops out
of the queue failed on the combined tree; read the `merge_group` run, not the PR
run.

**Without the queue**, auto-merge **waits**; it does not update the branch.
Whenever `main` moves the PR goes stale, so run `gh pr update-branch <n>` and
let the checks re-run.

Either way `--delete-branch` is still needed explicitly since the repo does not
auto-delete on merge, and with the queue the merge method is the queue rule's
own (`SQUASH`), whatever flag is passed.

Merging immediately means CI runs _post-merge_ — so "merge when green" is on
you: **watch the post-merge CI runs to completion**
(`gh run watch <id> --exit-status`, or poll `gh run list --branch main`) and
confirm every check passes. If one fails, that is a real regression on `main` —
fix it forward immediately, don't leave it red.

Then sync and clean up: `git checkout main && git pull --ff-only`, delete the
merged local branch, and `git fetch --prune`.

## Conventions this gate enforces (the point of packaging it)

| Convention                                       | Why                                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| No `Co-Authored-By` trailer                      | Standing user preference for this repo                                                                                                      |
| Squash merge (`--squash --auto --delete-branch`) | Repo squashes; `--auto` enters the merge queue (or, without one, waits on `strict` and needs `update-branch`); branches aren't auto-deleted |
| Prettier `--write` before commit                 | Formatting is a CI gate (`format:check`); avoids a red CI round-trip post-push                                                              |
| Exclude local IDE/agent churn from staging       | `settings.json`/caches aren't part of the change                                                                                            |
| Update `docs/roadmap.md` + check doc drift       | Drift this project explicitly tracks                                                                                                        |
| Adversarial review before the push, not after    | Cheapest defect-catch is before the PR                                                                                                      |

## Rationalizations to reject

- _"It's a small change, skip the review."_ Small diffs introduce the caller
  regressions no one looks for — the review is cheapest exactly when the change
  looks trivial.
- _"Checks are green, open the PR and review it there."_ Green checks are not a
  review, and every fix after the push costs another CI run.
- _"Tests pass, just merge."_ Passing tests prove the paths you thought of. The
  adversarial pass is for the paths you didn't.
- _"CI has no required checks, so I don't need to watch it."_ Then nothing else
  will — post-merge red on `main` is yours to catch.
- _"I'll fix the doc/roadmap later."_ Later is how drift accumulates; it's one
  edit now.

## Stop conditions

Stop and hand back to the human when: a confirmed finding needs a product
decision you can't make; the review surfaces a design flaw that warrants
re-scoping rather than patching; a merge conflict needs human judgment; or CI
fails for a reason you can't safely fix forward. Never force-merge past a red
gate or an unresolved confirmed finding.
