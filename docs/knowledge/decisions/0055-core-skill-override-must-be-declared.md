---
number: 0055
title: A layered skill that replaces a bundled skill must declare it
date: 2026-12-22
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1972
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0055 — A layered skill that replaces a bundled skill must declare it

**Status:** accepted **Date:** 2026-12-22 **Deciders:** Bri Stevenski
(maintainer), approving the Recommended policy of audit 5
(`docs/changes/audit-overlay-shadowing/report.md`) **Related:**
[#1972](https://github.com/bop-clocktower/canary/issues/1972), #1930;
`docs/specs/skill-discovery.md` success criterion 2; ADR 0028 (overrides are
visible in provenance)

## Context

Skills resolve bundled < overlay < global (`~/.canary/skills/`) < local (the
repo's `.canary/skills/`). Any tier above bundled could take a bundled skill's
name, and nothing said so. For a `cli:` gate such as `canary-blackhawk --strict`
the replacement's exit code became the gate's verdict. Audit 5 showed a stub
printing "0 findings" turning the gate green from every tier, including a copy
added to `.canary/skills/` in the same pull request it was meant to check. A
reviewer sees a skill file being added, not a CI change.

`--allow-executable-skills` did not help. It is one switch for every tier, and
CI has to pass it for the real gate.

## Decision

1. **Declare or be refused.** A layered skill whose `name:` equals a bundled
   skill's name must carry `overrides: <that name>` in its frontmatter. The
   value must be the skill's own name; naming any other skill is not a
   declaration. Without it, `canary skills run` refuses the skill with one line
   naming the file, the tier and the missing key, and exits 2 (a usage error).
   `canary skills list` marks it `[error]` and `canary overlay lint` reports an
   error. The bundled skill does not silently come back in its place: the
   refusal is the signal.
2. **A declared override is loud.** Each `skills run` prints
   `<name>: running <tier> copy <path>, overriding the bundled skill` to stderr.
   `skills list` marks the row `[overrides bundled]`.
3. **Doctor lists them.** `canary doctor` has an `engine:core-overrides` row. A
   declared override is a `warn` that names it with its tier, an undeclared one
   is a `fail`, and an unreadable bundled tier is a `skip`, never a pass. This
   follows ADR 0028's rule that an override shows up in provenance.
4. **`migrate` refuses too.** `migrate --apply` does not vendor an undeclared
   core-named overlay skill; it reports it as `not deployed`. `migrate --check`
   reports it as `refused` and exits 1, so it is never "In sync". Refusing
   rather than only reporting was chosen because a vendored copy is a local-tier
   skill that `skills run` would refuse anyway, and it keeps shadowing core
   after the overlay is removed. Deploying it would plant a broken gate in the
   consumer's repo and wait for someone to notice.
5. **No bundled tier, no verdict.** When the bundled tier is missing or holds
   zero skills, the check compared nothing, and that is an abstention (ADR
   0009), not "nothing shadows core". Every surface prints
   `bundled skill list unavailable, so the core-override check could not run`.
   `skills run` abstains with exit 3 on an executable layered skill and still
   loads a prose one, `migrate` vendors nothing, and the doctor row is a `skip`
   that names its 0 denominator.

## Consequences

- Breaking change: an undeclared override that used to run silently is now
  refused. The fix is one frontmatter line, `overrides: <name>`.
- The rule lives twice, in the engine (`ts/src/core/core-override.ts`) and in
  the npm package (`npm/src/core-skills.ts`), because the two ship separately.
  Both must change together.
- The declaration is written by the same author who could write the stub, so
  this does not stop a hostile pull request. It makes the substitution visible
  in the diff, in every run's stderr, and in `doctor`. That is what review needs
  to catch it.
