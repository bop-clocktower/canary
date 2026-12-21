---
number: 0053
title: One reporting standard, every panel tested against every shape
date: 2026-12-19
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1151
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0053 — One reporting standard, every panel tested against every shape

**Status:** accepted **Date:** 2026-12-19 **Deciders:** Bri Stevenski
(maintainer), as decisions S13–S15 of the
[QA site showcase spec](../../changes/qa-site-showcase/proposal.md), merged in
PR #1871 **Related:**
[#1151](https://github.com/bop-clocktower/canary/issues/1151); ADR 0036 (no
composite score); ADR 0052 (the suite says what it covers)

## Context

Each project reports slightly different things. A dashboard page gets built
around the project that reports the most, then looks empty or wrong for the
rest, and nobody can tell a broken page from a project that never sent the data.

## Decision

1. **One short, fixed list says what a project can report:** declared suites,
   level, features, full test list, descriptions, quarantine list and quality
   measures. The `standardItem` enum in `site.v1.schema.json` is the one copy.
2. **Each item is reported, partly reported, not reported, or does not apply.**
   "Does not apply" needs a declared reason. Data beats a declaration. Counts
   are shown; a percentage or a total is not (ADR 0036).
3. **One function decides.** `lib/site-kit/standard.js` works the states out for
   every place that shows them.
4. **Every panel runs against every project shape.** The shapes are made-up
   projects in `agents/skills/lib/contracts/shapes/`, one per way a project can
   look. Panels are read from the kit's registry, so a new panel is tested
   without anyone adding it to a list.
5. **Nothing branches on a project's name.** Renaming a scope changes its label
   and nothing else, which the same test checks.

## Consequences

- A panel built around one project fails the suite, which names the panel and
  the shape.
- A new way for a project to look is one new shape, not an edit to each panel's
  tests.
- The shapes ship as `canary-test-cli/project-shapes`, so another dashboard can
  test its own pages with them. They are therefore a public interface: renaming
  or removing one is a breaking change.
- The shape test catches a panel that renders nothing, throws, formats a missing
  value (`NaN`, `0/0`), or names another project. It also checks that the panels
  about a quarantine ledger, quality measures or test results read differently
  when that input is missing and when it is empty. It cannot catch every missing
  value shown as a plain `0`; each panel's own tests must do that.
- A feed is judged as one project. Two projects need two feeds.
