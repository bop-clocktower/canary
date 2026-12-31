---
number: 0060
title: verify reads its bar from the base commit
date: 2026-12-31
status: accepted
tier: large
source: docs/changes/verify/proposal.md
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0060 — `verify` reads its bar from the base commit

**Status:** accepted **Date:** 2026-12-31 **Deciders:** the maintainer,
approving the verify spec (`docs/changes/verify/proposal.md`) **Related:** ADR
0057 (canary can only lower a "ran against" claim), ADR 0058 (`check` fails only
on findings in changed files)

## Context

`canary verify` decides which journeys a PR has to prove from
`.canary/coverage.json`, a file the PR can edit. If it read the PR's copy, a PR
could unmark the journey it breaks and pass. But a PR also has to be able to
move its tests, and then the old command or paths no longer fit.

## Decision

1. **What decides the bar comes from the base:** which journeys exist and are
   critical, `minutes`, `unrelated`, templates, and everything that leaves a
   journey out. The base is the commit where the branch left it, the same one
   the changes are measured from.
2. **How the tests are started comes from the PR:** `command` and `report`.
3. **A PR can add but not take away:** `paths` of a critical journey and `env`
   are the base's plus any the PR adds.
4. **`ranAgainst` is the weaker of the two.** If either side doesn't state it,
   it is unstated.
5. **Added paths only find tests.** Which journeys a change needs is decided
   with the base's paths. Tests are placed under both sets, so a path added to
   one journey can't take a test away from another.
6. **The report names what the PR changed:** `critical`, any journey's `paths`,
   and every setting in the `verify` block. A template or `notApplicable` change
   isn't named itself, only what it does to those fields.
7. **A base that can't be used is exit 3, never a pass and never a fallback to
   the PR's copy.** That covers a commit that isn't in the checkout, a config
   that can't be read, and one with no critical journey or no `verify` block.

## Consequences

- The PR that first adds the config exits 3. It takes effect once merged, so
  `verify` becomes a required check after that.
- A shallow checkout exits 3. CI has to fetch the history. So does a partial
  clone that left the base's config out: `verify` never fetches.
- A PR can still change `command` to one that proves less. The report says the
  command changed, and a person has to read it.
- The coverage config loaders read through one small interface, so the same code
  reads the files on disk and the files in a commit.
