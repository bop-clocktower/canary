---
name: canary-pr-guardian
description: >
  PR/pre-commit test-guardian orchestrator: runs the deterministic Tier-0
  diff-coverage pass, audits affected tests via canary-test-reviewer (Tier 1),
  and — at the desk with authorTests opt-in — authors missing tests via
  canary-test-author (Tier 2), staging them and blocking the commit once for
  human review. Use to guard a change's test quality before it lands.
---

# Canary: PR Guardian

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

Guards a change's test quality before it lands. Composes the deterministic
Tier-0 diff-coverage engine with two native agents — `canary-test-reviewer`
(read-only audit) and `canary-test-author` (authoring) — under a strict
write-safety model. This is the **Option A** driver: the engine never calls an
LLM; **this skill** invokes the agents in-session and enforces
stage-and-block-once.

**On the tier numbers.** Here they name this skill's own phases, not a repo-wide
capability scale: Tier 0 is the deterministic `canary guardian pr-check` engine,
Tier 1 is the agent audit, and Tier 2 is the authoring pass. They are not a CLI
flag — `pr-check` has no `--tier` option. The engine reads the requested tier
from `guardian.pr.tier` in `canary.config.json` (or `canary.guardian.pr.tier` in
`harness.config.json`), and the `--tier` in the `/canary-pr-guardian` argument
hint is an argument to this skill. `Tier-0` is the one number with a repo-wide
meaning (deterministic, no network, no agent), and `Tier-1`/`Tier-2` are
guardian-local by
[ADR 0015](../../../../docs/knowledge/decisions/0015-skill-capability-vocabulary.md).
Do not carry them into other skills.

## When to Use

- Before opening or updating a PR, to check that new/changed code is tested.
- As a pre-commit companion when `preCommit.authorTests: true` is set and you
  want the guardian to author the missing tests for you (at the desk only).
- NOT in CI for Tier-2 write-back — that is a NON-GOAL. CI runs Tier-0 only (the
  `CANARY_GUARDIAN_AGENT` env is unset there).
- NOT for advisory guidance while a change is still being written. Use
  [`canary-dev-pipeline`](../dev-pipeline/SKILL.md) for that: it never blocks.
  Anything that should block stays here.

## Safety model (non-negotiable)

- **NEVER commit or push.** This skill only authors and `git add`s. The human
  reviews the staged tests and re-commits.
- **Honor every `skipped` reason** from `author-plan` verbatim (opt-in-off /
  tier / fork / collision / loop-guard). Never override a skip.
- **Block once.** When `block.block == true`, print the block message and stop —
  leave the staged tests for the human. The loop-guard sentinel you write in
  Phase 3 is what stops the guardian re-authoring over its own output on the
  next run. It is stamped with the current `HEAD` and expires by itself once the
  human's review commit moves `HEAD` — never delete it yourself.
- **Authoring is opt-in.** No `preCommit.authorTests: true` ⇒ no writes, ever.
- The `<!-- canary-mission-briefing -->` test charter comment is not guardian
  output and never a verdict; guardian neither reads nor edits it (see
  `canary-mission-briefing`).

## Phases

### Phase 0 — Deterministic scope

Run the Tier-0 pass and read its findings:

```bash
canary guardian pr-check --format json
```

Findings are `untested-new-code` gaps. If there are none, report clean and stop
— unless the run **abstained** (exit 3, `abstained: true`). A test-only diff
whose only findings are `weak-test` checked no source unit, so it abstains
rather than passing (#1305); report the abstention and its weak-test findings,
never "clean".

**Coverage regressions (#606).** `--coverage` alone answers only "is this
changed unit covered at all?". To also catch a unit whose coverage _fell_
against the base branch, pass the base ref's report as well:

```bash
canary guardian pr-check --coverage lcov.info --base-coverage base-lcov.info --format json
```

That adds `coverage-regression` findings, graded by how many percentage points
were lost. Most CI never uploads a base-branch artifact; without
`--base-coverage` the run degrades **loudly** to "delta unavailable — head-only"
and `coverage_delta.status` reports `unavailable`. Read that field before
treating an empty finding list as "no regressions" — a run that compared nothing
has abstained, not passed.

**Sticky-comment identity (#1352).** `--post-comment` updates guardian's own
sticky comment in place, and it recognizes that comment by its author, never by
the marker alone. The default author is `github-actions[bot]`. When the token
posts as anyone else, name that author or the run stacks a new comment every
time:

```bash
export CANARY_GUARDIAN_LOGIN='my-app[bot]'     # replaces github-actions[bot] (a PAT's login, or an App's <slug>[bot])
export CANARY_GUARDIAN_APP_SLUG=my-app         # also match a Bot acting through this GitHub App
```

Both are optional. An empty or whitespace-only value counts as unset. A comment
is adopted only when its author matches the configured login, or is a `Bot`
acting through the configured App; any other comment carrying the marker is
never adopted. `canary guardian precision` reads the sticky under the same
identity.

### Phase 1 — Quality audit (Tier ≥ 1, read-only)

Export the availability signal so the probe reports the ceiling, then audit the
affected tests with `canary-test-reviewer`:

```bash
export CANARY_GUARDIAN_AGENT=1   # or 2 when authoring is enabled
```

If this checkout is a **fork** (an untrusted/read-only context — detect it, e.g.
`git config --get remote.origin.url` pointing at a fork, or a CI fork PR), arm
the fork guard so the engine's safety layer never authors on it:

```bash
export CANARY_GUARDIAN_IS_FORK=1   # any value other than "0"/unset means fork
```

Leave `CANARY_GUARDIAN_IS_FORK` unset (or `0`) at your own desk on a trusted
checkout. The guard fails CLOSED: any ambiguous value is treated as a fork and
authoring is skipped.

Use the `canary-test-reviewer` agent to review the affected tests. This is
**read-only** — surface weak-test findings; write nothing.

### Phase 2 — Authoring plan (Tier 2 + opt-in)

Ask the engine's safety layer for the plan (intents + block decision):

```bash
canary guardian author-plan --json
```

The JSON is `{"intents": [...], "block": {...}}`. Each intent carries `status`
(`planned` | `authored` | `skipped`), `target_path`, `requirement`, and a
`skip_reason` when skipped. **Do not author anything the plan skipped** — the
Engine guards (opt-in, fork, collision, loop-guard) are authoritative.

### Phase 3 — Author, stage, block once

For each intent with `status: "planned"`, use the `canary-test-author` agent
with the intent's `requirement` as the task and `target_path` as the
destination. **Never overwrite an existing file at `target_path`.** The engine's
collision guard runs at plan time, so between planning and writing another
PR/session may have created the file (a TOCTOU window). If the target already
exists at write time, skip that intent and report it — do not clobber it. Then
stage the authored files:

```bash
git add <target_path>
```

When `block.block == true`, record the guardian-authored paths in the loop-guard
sentinel BEFORE blocking, by running the deterministic producer command once per
authored path:

```bash
canary guardian mark-authored --path <target_path> [--path <target_path> ...]
```

This is a real CLI step (not something you `touch` yourself): it writes the
sentinel inside the real git dir and records exactly the paths you authored,
stamped with the current `HEAD`. `author-plan` reads it on the next run and
returns a `loop-guard` skip **while `HEAD` is unchanged**, so the guardian never
authors on top of its own output — and once the human commits the reviewed
tests, `HEAD` moves and authoring re-enables itself.

Then print `block.message` (the "N test(s) authored & staged — review and
re-commit" notice) and **stop**. Do not commit. The human reviews the staged
tests and re-commits.
