---
number: 0054
title: Manual case review is local, advisory and has one rule set
date: 2026-12-20
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1884
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0054 — Manual case review is local, advisory and has one rule set

**Status:** accepted **Date:** 2026-12-20 **Deciders:** Bri Stevenski
(maintainer), as decisions C1, C3, C6 and C7 of the
[case review spec](../../changes/case-review/proposal.md), merged in PR #1885
**Related:** [#1884](https://github.com/bop-clocktower/canary/issues/1884); ADR
0036 (no composite score)

## Context

A manual case is often impossible to run: it has no steps, its last step says
"works", or the same case was pasted in three times. Two places will want to say
so: the canary site's review page, and other tools where cases are kept.

## Decision

1. **One rule set.** `lib/site-kit/case-review/` decides what is worth a note.
   Other programs import it as `canary-test-cli/case-review`; they do not copy
   it.
2. **No globals.** The rules use ES builtins only, so they run in a page, in
   Node, or anywhere else. A test lints them that way.
3. **Local.** The page reviews cases in the browser. It saves nothing and sends
   nothing.
4. **Advice only.** No score, no verdict and no exit code. Every note names the
   case and step and says what is missing.
5. **Only near-certain duplicates.** The same case, or the same title. Shared
   wording was measured and dropped: lookalikes share more words than real
   duplicates do. Any new way to find duplicates is judged on the labelled pairs
   it was not tuned on.

## Consequences

- The page cannot find a duplicate of a case it was not given, and it does not
  find one that someone reworded. It says so.
- A caller that wants to block on advice has to build that itself.
- Filler phrases and word endings are English. Other languages get only the
  checks that do not depend on them.
