---
number: 0049
title: The required guardian check stays green, and loud, when it abstains
date: 2026-12-01
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1757
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0049 — The required guardian check stays green, and loud, when it abstains

**Status:** accepted **Date:** 2026-12-01 **Deciders:** Bri Stevenski
(maintainer), signed off 2026-12-02 **Related:**
[#1757](https://github.com/bop-clocktower/canary/issues/1757) (this decision);
[#1748](https://github.com/bop-clocktower/canary/issues/1748) (the audit that
raised it); #1755 (made the case loud); #1738 (the hook change it would have
blocked); ADR 0009 (exit 3 means abstained); ADR 0010 (promote a check once its
precision is known); ADR 0011 (required status checks); ADR 0024 (guardian
coverage scope for non-ts trees); ADR 0026 (a partial measure is kept and
disclosed)

## Context

`guardian` is a required status check (`.github/required-checks.json`,
`{ "check": "guardian", "workflow": "guardian.yml" }`). Its "Guardian pr-check"
step in `.github/workflows/guardian.yml` runs `guardian pr-check` and maps the
CLI's exit code to the job result: 1 (a real finding) and any unexpected code
stay red, and 3 (abstained, ADR 0009) is annotated with a `::warning` and the
step exits 0. That mapping is what ADR 0009 asked workflow templates to do:
"handle 3 explicitly rather than treating non-zero as failure".

Exit 3 covers two different situations on a PR. A diff of docs, tests or config
had nothing to check, and abstaining is the honest answer. A diff that changed
an executable script changed shipped behaviour that no coverage rung can reach:
scripts sit below the source floor and are skipped as `non-source` before
scoring. `isScriptPath` (`ts/src/guardian/diff-coverage/paths.ts:180`, the
`SCRIPT_EXTENSIONS` set: `.sh`, `.bash`, `.zsh`, `.ps1`, `.psm1`) is what tells
those skipped files apart from docs and config. Until #1755 the two read
identically. The audit in #1748 found 14 of 36 successful `guardian` runs were
abstentions, one of them #1738, a change to `hooks/canary-session-siren.sh`.

PR #1755 made the second situation loud without changing any exit code. When the
structural abstention path (`abstainPrCheck`, `ts/src/guardian/cli.ts`) finds
changed script files among the skipped entries (`unverifiedCodePaths`,
`ts/src/guardian/pr-check.ts:486`), it names them in five places:

- a log line starting with `UNVERIFIED_CODE_MARKER`,
  `guardian: abstained on unverified code` (`ts/src/guardian/pr-check.ts:466`),
  followed by the file count and paths;
- a `::notice title=Guardian abstained on unverified code::` annotation;
- the step summary (`appendStepSummary`);
- `unverified_code` in the `--format json` document, `[]` for a nothing-to-check
  abstention;
- the sticky comment headline, which says the code was not verified.

The workflow adds a sixth: a `::warning` with its own title,
`Guardian abstained on unverified code`, when the log carries the marker. The
step's comment says that whether this case should fail the required check is a
merge-policy decision, left open on #1748. #1748 is closed, so this ADR is that
decision.

What the repo exposes to the case today: `git ls-files` lists two tracked
scripts, `hooks/canary-deep-siren.sh` and `hooks/canary-session-siren.sh`, and
12 commits on `main` touched a script file between 2026-09-01 and 2026-12-01.
`guardian` does not read a critical-areas file (no module under
`ts/src/guardian/` references one), and the repo commits no
`.canary/critical-areas.json`.

Evidence measured for this record, and its limits. The 60 most recent
`guardian.yml` runs span 2026-11-30T17:02Z to 2026-12-01T20:22Z: 54 success, 4
failure, 2 cancelled. All 54 successful runs executed `guardian pr-check`; 24 of
them carried the plain abstention warning (nothing to check), and 0 carried the
marker line or the unverified-code warning. The SELECT step of this fleet run
reported only 4 of those runs as having a "Guardian pr-check" step. That count
was an artifact: `gh run view --log` labels most lines `UNKNOWN STEP`, so
counting by step name undercounts. A second trap: the workflow's own script
text, echoed into the log, contains the bare phrase
`guardian: abstained on unverified code` in its `grep` pattern, so a count that
greps for the bare phrase matches every run. Matching the marker followed by
`: <n> changed code file(s)` gives 0. Zero script abstentions in 54 runs over
about 27 hours says the case is rare, but the window is too short to say how
rare, or whether the loud signal is acted on. That gap is why this decision
carries a revisit trigger.

## Decision

**Option B: the required `guardian` check keeps passing when `pr-check` abstains
on changed shipped code it cannot verify, and stays loud about it.** Nothing
changes in code. The CLI still exits 3, the workflow still maps 3 to a passing
job with a titled `::warning`, and the five #1755 surfaces stay as they are.
This decision is held for now, against the measured trigger below.

### Why this does not contradict ADR 0009

ADR 0009's rule is that an abstention is not a pass, and its defect class was
"abstention rendered as success". That rule is about what the gate reports, not
about whether a merge is blocked:

1. **The exit semantics are unchanged.** `guardian pr-check` exits 3 on this
   case, not 0. Any consumer reading the CLI's code sees an abstention.
2. **It is reported as an abstention everywhere a person or tool looks.** The
   log line, the notice, the warning, the step summary, the JSON field and the
   sticky headline all say the code was not verified. None of them says "pass".
3. **ADR 0009 itself chose this posture for the workflow.** It accepted that a
   docs-only PR exits 3 in CI and that the workflow handles 3 explicitly. The
   job going green on exit 3 is the same mapping, now with a second, separately
   titled warning for the case where real code went unchecked.

ADR 0011 makes a red required check block the merge; it does not require every
abstention to be red. ADR 0010 says a check is promoted once its precision is
known, and the precision of "block on an unverified script" is not known yet.
ADR 0024 set the same bar for coverage-exempt trees: a skip may map to exit 0 or
3, provided the comment never reads as a coverage pass. ADR 0026 is the pattern
for keeping a partial measure and disclosing the gap where it is read.

### Revisit trigger

The decision is reopened when this count crosses a threshold. The count is taken
by hand (or by a later script) and posted on
[#1757](https://github.com/bop-clocktower/canary/issues/1757).

- **Window.** A rolling 60 days. The first evaluation is due on or after
  2027-01-30. 60 days stays inside the default 90-day Actions log retention, and
  at the observed rate (12 script-touching commits in three months) it should
  hold several script PRs.
- **What is counted.** Each PR merged to `main` in the window whose **last**
  `guardian` run before merge printed the marker line. That is a "marker PR".
  Reruns and earlier pushes on the same PR are not counted again.
- **How it is counted.** List the runs, fetch each log, and match the marker
  followed by its count:

  ```bash
  gh run list --workflow guardian.yml --event pull_request \
    --created '>=<start>' --limit 1000 \
    --json databaseId,headBranch,conclusion,createdAt
  gh run view <id> --log \
    | grep -E 'guardian: abstained on unverified code: [0-9]+ changed code file'
  ```

  Do not count by step name (the `UNKNOWN STEP` artifact) and do not grep the
  bare phrase (the echoed script text). Map each run to its PR by head branch.

- **What is judged.** A marker PR is "answered" when the same PR adds or changes
  a test file that names the script's basename, as #1738 did
  (`ts/test/install-siren.test.ts` names `canary-session-siren` 14 times). It is
  "unanswered" otherwise.
- **Denominator.** PRs merged to `main` in the window that had at least one
  `guardian` run.

Thresholds:

| Result in the window                                                                       | Outcome                                                                                      |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Fewer than 30 PRs in the denominator, or more than 10% of run logs could not be fetched    | The evaluation abstains. Report it as abstained, extend the window, do not call B confirmed. |
| 0 or 1 unanswered marker PR, and no escaped defect                                         | B stands. Post the counts and set the next evaluation 60 days out.                           |
| 2 or more unanswered marker PRs                                                            | Reopen toward A, or toward C if its prerequisite holds (below).                              |
| Any bug issue whose fix touches a script that merged as a marker PR (any time, any window) | Reopen at once, regardless of the counts.                                                    |

When the decision reopens, C is the target instead of A only if both hold: the
repo commits a critical-areas file that `guardian` can read, and every
unanswered marker PR in the window touched a path that file marks HIGH. Without
that file, C has no input, and A is the target.

### Assumptions made

Routine defaults taken in autonomous mode; each is the maintainer's to confirm
or override at sign-off.

- **A 60-day window, first evaluation on or after 2027-01-30.** Chosen against
  the 90-day log retention and the observed script-change rate.
- **The unit is a merged PR on its last run, not a run.** Reruns and
  intermediate pushes would otherwise inflate the count.
- **"Answered" means a test file in the same PR names the script's basename.**
  It is a cheap, checkable proxy for "someone verified this by another route".
  It does not prove the test exercises the change.
- **The threshold is 2 unanswered marker PRs per window, plus any escaped
  defect.** One unanswered PR can be an accident; two in 60 days says the
  annotation is not being acted on.
- **Abstain below 30 merged PRs or above 10% unreadable logs.** A count over a
  collapsed denominator is not evidence for B.
- **The counts are posted on #1757**, and #1757 stays the place the trigger is
  tracked until the maintainer decides otherwise at sign-off.
- **No discovery, analysis or proposal files** were written under
  `docs/architecture/`. The fork was answered at the fleet's CONFIRM step, and
  this record carries the options.

## Consequences

### Positive

- No merge friction for script changes that are verified some other way. #1738
  changed `hooks/canary-session-siren.sh` and carried a test naming it; under A
  it would have been blocked until someone overrode a required check.
- ADR 0009's exit vocabulary is untouched. The CLI's exit 3 means the same thing
  in this repo and in every consumer's workflow.
- The decision is falsifiable. The trigger names the count, the command, the
  window and the threshold, so "we never revisited it" is visible on #1757.

### Negative

- **It relies on people reading the annotation.** A green required check is the
  signal most reviewers act on. Mitigation: six named surfaces, a separately
  titled warning so the case cannot be mistaken for a docs-only abstention, and
  the trigger, which reopens the decision if marker PRs go unanswered.
- **The marker undercounts.** It prints only on the structural abstention path,
  when nothing in the diff was eligible. A PR that changes a script and a scored
  TS file is scored on the TS file; the script is still dropped as non-source,
  but no marker line prints, so the trigger does not see that PR. Mitigation:
  none in this decision. If the count is to cover mixed PRs, the marker (or a
  sibling line) has to print on the scored path too, which is a code change for
  a follow-up, not this ADR.
- **Counting is manual.** Nothing schedules the evaluation. Mitigation: the due
  date is in this record and on #1757. A scheduled job that runs the count is a
  reasonable follow-up once the method has been used once by hand.

### Neutral

- **Docs this makes wrong.** The "Guardian pr-check" step comment in
  `.github/workflows/guardian.yml` says the merge-policy question is "open on
  #1748". It should point to this ADR instead. That edit belongs to the change
  that accepts this record, not to this PR, which only adds the ADR and its
  index row.
- No code, workflow, ruleset or `.github/required-checks.json` change.

## Alternatives Considered

- **(A) Fail the required check when it abstains on changed shipped code.** The
  workflow would map exit 3 to a failing job whenever the marker line is
  present. It honours ADR 0009 in its strongest reading on a required gate: an
  abstention over real code could never merge unnoticed. Rejected for now. It
  would have blocked #1738, which had a test for the hook it changed, until
  guardian could verify shell code or a maintainer overrode the check, and
  overriding a red required check is the reflex ADR 0011 exists to avoid. With 0
  marker runs in the measured sample, there is no evidence yet that the loud
  signal is being ignored. A is the target the trigger reopens toward.
- **(C) Fail only when an unverified file is on a critical-areas HIGH path.**
  Blocks the risky subset and lets the rest through loudly. Rejected for now
  because it has no input: `guardian` does not read a critical-areas file, and
  the repo commits none, so in this repo C would itself abstain on every case it
  is meant to catch. Adopting it means building that wiring first. The trigger
  prefers C over A only once that prerequisite exists.

## Action Items

- [x] Maintainer sign-off on this record, including the assumptions above —
      owner: maintainer — by: next ADR review.
- [x] On acceptance, repoint the "Guardian pr-check" step comment in
      `.github/workflows/guardian.yml` from #1748 to ADR 0049 — owner: whoever
      lands the acceptance — by: the acceptance PR.
- [ ] First trigger evaluation, counts posted on
      [#1757](https://github.com/bop-clocktower/canary/issues/1757) — owner:
      maintainer or a fleet run — by: on or after 2027-01-30.
