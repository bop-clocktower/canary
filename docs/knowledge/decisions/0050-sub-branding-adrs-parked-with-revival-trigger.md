---
number: 0050
title: Sub-branding ADRs 0027 and 0028 are parked until a revival trigger
date: 2026-12-01
status: retired
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1763
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0050 — Sub-branding ADRs 0027 and 0028 are parked until a revival trigger

**Status:** retired **Date:** 2026-12-01 **Deciders:** Bri Stevenski
(maintainer), signed off 2026-12-02 **Related:**
[#1763](https://github.com/bop-clocktower/canary/issues/1763) (this decision);
[#1753](https://github.com/bop-clocktower/canary/issues/1753) (the 2026-11-26
harness-audit that found the gap); ADR 0027 (brand registry with codegen
stamping and a drift gate); ADR 0028 (six-scope flair cascade with per-value
provenance); ADR 0010 (a check is promoted once its precision is known); ADR
0011 (required status checks are declared in the repository); ADR 0031 (voice
never touches machine-readable output);
`docs/changes/bop-subbranding/proposal.md`

> **Retired 2026-12-28.** The two ADRs this one parked, 0027 and 0028, are
> retired, so its revival trigger no longer applies. Bringing sub-branding back
> needs a new ADR.

## Context

ADR 0027 and ADR 0028 were accepted on 2026-09-15 from the BoP sub-branding
proposal (`docs/changes/bop-subbranding/proposal.md`). Both say in their own
Consequences that nothing is built by the ADR, and both point to #1763 for the
implementation. The 2026-11-26 harness-audit (#1753) found that nothing tracked
that work, so an `accepted` row in the decisions index read as "done".

What exists on `main` was checked against `origin/main` at 02f8ab56 with
`git cat-file -e` and `git ls-tree`:

| ADR  | Artefact                                                       | On `main` |
| ---- | -------------------------------------------------------------- | --------- |
| 0027 | `brand/registry.json` (and any `brand/` directory)             | no        |
| 0027 | `scripts/generate-brand.mjs`                                   | no        |
| 0027 | a `generate-brand --check` step in any workflow or script      | no        |
| 0027 | any skill's `scripts/brand.mjs`, or a repo-level `BRANDING.md` | no (0)    |
| 0028 | `ts/src/core/flair.ts` with `resolveFlair(sources)`            | no        |
| 0028 | any `flair` reference under `ts/src` or `agents`               | no (0)    |

`git grep generate-brand` finds the string only in the proposal and ADR 0027.
The issue's "nothing is built" table holds.

The need the two ADRs answer has not appeared either. ADR 0027 solves "shared
brand data inside self-contained skills drifts". Today, of the 43 skill
directories under `agents/skills/claude-code/`, none carries a
`scripts/brand.mjs` or a `BRANDING.md`. Exactly one skill carries a copy of
shared voice data: `canary-test-reporter/voice-lines.json`, a copy of the repo's
`voice/lines.json`, read by
`agents/skills/claude-code/test-reporter/scripts/voice.mjs`. That one copy is
already held to its source by a byte-equality test ("the skill ships a
byte-identical copy of voice/lines.json",
`agents/skills/test/canary-test-reporter-voice.test.ts:284`). One copy with an
equality test does not drift, so a registry and a generator would replace a test
that already works.

ADR 0028 solves "users need flair set per company, client, codebase,
environment, test set and run". The only flavor control shipped today is an
on/off switch in the same reporter skill (`CANARY_NO_FLAVOR`, `NO_FLAVOR` and
`--no-flavor`, `voice.mjs`), and ADR 0031 already keeps voice out of
machine-readable output. No issue in the tracker asks for a flair level, a
per-client override or a scope cascade: a search for `flair`, `brand registry`
and `sub-branding` returns only #1763 and #1753.

The source proposal is still a draft. Its Success Criteria and Implementation
Order are headed "agent-recommended, pending review", and its "Deferred process
steps" list a soundness review, roadmap promotion and human sign-off on those
two sections, none of which has happened. Its Overview also says blackhawk has a
tagline. `git grep -iE "tagline|epigraph"` over `agents/skills/claude-code/`
finds none, so that premise is out of date as well.

The ADR status vocabulary in `docs/knowledge/decisions/README.md` is fixed:
`proposed`, `accepted`, `superseded by NNNN`, `rejected`. There is no "parked"
or "accepted, not built" state. The maintainer chose to defer the build at the
adr-fleet CONFIRM step (option C), which needs a record that carries that state
and says what would end it.

## Decision

ADR 0027 and ADR 0028 stay `accepted`, and their design stands. They are
**parked**: not scheduled, not on the roadmap, and not owed by anyone. This ADR
is where that parked state lives, because the README vocabulary has no word for
it. Their status lines are not changed.

### Revival trigger

The build reopens when any one of these is observed. Each is checkable from the
repository or the tracker, not from memory.

1. **A second hand-maintained brand copy.** A second skill under
   `agents/skills/claude-code/` ships its own copy of shared brand or voice data
   (a `voice-lines.json`, a `scripts/brand.mjs`, a `BRANDING.md`, or a tagline,
   epigraph or accent table copied from `voice/` or another skill). Today the
   count is 1 (`canary-test-reporter`). The check is:

   ```bash
   git ls-tree -r --name-only origin/main agents/skills/claude-code \
     | grep -E '/(voice-lines\.json|scripts/brand\.mjs|BRANDING\.md)$'
   ```

   Two or more lines is the trigger. At two copies, a per-copy equality test
   stops being the cheaper option, which is the point where ADR 0027's generator
   pays for itself.

2. **Observed drift.** A bug, PR or failing test shows brand or voice text
   drifting between a source and a copy, or between two skills that should
   match. A red run of the equality test at
   `agents/skills/test/canary-test-reporter-voice.test.ts:284` that was fixed by
   re-copying counts.

3. **A named consumer need for more than on/off.** An issue from a user or an
   engagement asks for something the `CANARY_NO_FLAVOR` switch cannot express: a
   flavor level between off and full, a per-client or per-environment override
   (for example "this client must never see the birds"), or a report of which
   scope set the current flavor. That is the need ADR 0028 was written for.

A trigger is recorded by opening a new issue that cites this ADR and names which
trigger fired and the evidence (the `ls-tree` output, the drift PR, or the
consumer issue).

### What happens on revival

1. The proposal's Success Criteria and Implementation Order
   (`docs/changes/bop-subbranding/proposal.md`) get the review they are still
   waiting for, along with its other deferred steps: the soundness review, the
   `advise_skills` scan and human sign-off. Its Overview is corrected against
   what is on `main` at that time.
2. ADR 0027 lands before ADR 0028, or with it. The generator stamps the flair
   resolver into each skill's `brand.mjs` (ADR 0027 Decision, ADR 0028 Context),
   so a resolver with no generator to embed it has no way into the skills.
3. When the `generate-brand --check` drift gate lands, its CI job is recorded in
   `.github/required-checks.json` under `advisory` with a stated reason, not as
   required on day one. Per ADR 0010, a check is promoted once its precision is
   known. Per ADR 0011, a new check-producing job that is neither required nor
   advisory-with-a-reason fails `ts/test/workflow-false-green.test.ts`.
4. If the trigger was the third one (a consumer need) and the first two have not
   fired, the revival also asks whether ADR 0028 alone is enough on the core
   CLI, without ADR 0027's codegen. ADR 0028's coupling to 0027 exists only for
   stamping into skills. This ADR does not answer that question.
5. When the work is planned, ADR 0050 is marked `superseded by NNNN`, pointing
   at the record that schedules it.

### Assumptions made

These are routine defaults taken in autonomous mode. Each is the maintainer's to
confirm or override at sign-off.

- **No back-pointer edit to ADR 0027 or ADR 0028 in this PR.** Both already end
  with "Implementation is tracked in #1763", and #1763 will link here, so the
  chain from either ADR to this one already resolves. Editing accepted ADRs is
  left as an optional follow-up: a one-line "Parked by ADR 0050" under each
  Consequences section, in its own PR.
- **#1763 is closed as not planned once this ADR is accepted,** with a comment
  linking to ADR 0050. A revival opens a new issue (see the trigger above)
  rather than reopening #1763, so the new issue can carry the trigger evidence.
  This PR references #1763 and does not close it.
- **The second-copy threshold is two.** One copy with an equality test is
  working today. The trigger counts files by name, so a copy under another name
  is caught by the trigger's wider wording (a tagline, epigraph or accent table
  copied in), not by the command. That wider wording is a judgement call at
  review time.
- **No time-based revival.** Nothing reopens on a date alone. A calendar review
  would bring the question back with no new evidence, which is how it was parked
  in the first place.
- **The proposal file is not edited.** Its draft status and "pending review"
  headings are accurate as they stand.
- **No discovery, analysis or proposal files** were written under
  `docs/architecture/`. The fork was answered at the fleet's CONFIRM step, and
  this record carries the options.

## Consequences

### Positive

- The decisions index stops implying that sub-branding is built. A reader of ADR
  0027 or 0028 follows #1763 to this record and learns the design is accepted
  but parked, and what would restart it.
- The design work in 0027 and 0028 is kept. If a trigger fires, the build starts
  from two accepted decisions and a draft proposal, not from nothing.
- No code, generator, gate or CI job is added for a need nobody has raised. The
  existing equality test keeps covering the one copy that exists.
- The trigger is a command with a current baseline (1), so "has the need
  arrived?" is answered by running it, not by re-arguing it.

### Negative

- **Two accepted ADRs describe something that does not exist.** A reader who
  stops at the index still sees `accepted` next to 0027 and 0028. Mitigation:
  both ADRs already point to #1763, which will point here, and the optional
  back-pointer follow-up closes the gap from inside each ADR.
- **The trigger command only counts by filename.** A skill that copies brand
  text into a file with another name is missed by the command. Mitigation: the
  trigger's wording covers copied text, and the reporter's equality test is the
  pattern a new copy would most likely follow, which shows up in review.
- **The proposal ages while parked.** File paths and premises in it will drift
  further from `main`, as the blackhawk tagline line already has. Mitigation:
  step 1 of revival re-reviews the proposal before any planning.

### Neutral

- **Docs this makes wrong:** none. The decisions `README.md` gains one index
  row. The README's status vocabulary is not extended; a "parked" status would
  need its own decision, and one record carrying the state is enough for one
  case.
- No code, workflow or `.github/required-checks.json` entry changes.
- ADR 0031 is unaffected. It governs voice wherever voice exists, built or not.

## Alternatives Considered

- **(A) Build now: route #1763 to the roadmap for spec review and planning.**
  Rejected for now. The proposal's success criteria and order are unreviewed,
  and the measured need is one copy of voice data that a test already keeps in
  sync. Building a registry, a generator, a drift gate, a six-rung resolver and
  a `canary flair` command would add code, a CI job and a required-checks entry
  to solve a drift problem that has not happened and a scoping need nobody has
  asked for. This is the path the revival trigger leads to once the need
  appears.
- **(B) Retire: supersede or reject ADR 0027 and ADR 0028.** Rejected. The
  designs are not wrong, only early. ADR 0027 also sets a precedent the repo
  still wants ("future shared-data-into-skills problems default to registry +
  codegen + `--check`"), and rejecting it would lose that default for the next
  case. Re-deriving both decisions later would cost more than keeping them.
- **(C) Defer with a revival trigger (chosen).** Keeps both designs, says
  plainly that nothing is built or scheduled, and names the observable events
  that reopen the work.

## Action Items

- [ ] On acceptance of this ADR: close #1763 as not planned with a comment
      linking to ADR 0050 — owner: maintainer — by: sign-off.
- [ ] Optional follow-up: add a one-line "Parked by ADR 0050" pointer to the
      Consequences of ADR 0027 and ADR 0028, in a separate PR — owner:
      maintainer — by: when convenient.
- [ ] On a trigger: open a new issue citing ADR 0050, the trigger that fired and
      its evidence, then follow "What happens on revival" — owner: whoever
      observes it — by: when observed.
