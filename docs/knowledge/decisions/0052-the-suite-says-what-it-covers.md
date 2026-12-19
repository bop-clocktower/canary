---
number: 0052
title: The suite says what it covers
date: 2026-12-19
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1151
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0052 — The suite says what it covers

**Status:** accepted **Date:** 2026-12-19 **Deciders:** Bri Stevenski
(maintainer), as decisions S1–S4 of the
[QA site showcase spec](../../changes/qa-site-showcase/proposal.md), merged in
PR #1871 **Related:**
[#1151](https://github.com/bop-clocktower/canary/issues/1151); #1649 (features
and level in the ingest request); #1864 (the `annotations` field); ADR 0035 (the
versioned QA data contract); ADR 0036 (no composite score)

## Context

A QA page is asked which features are tested, and at what level. Something has
to map each test to a feature. A mapping kept in the dashboard is edited by
people who are not editing the tests, so it goes stale, and a stale mapping
shows up as a blank grid that nobody can explain.

The reporter already sends `features` and `level` to a dashboard (#1649), but
`canary.run/1` dropped both, and no field anywhere said in plain words what a
test checks. Other dashboards will read these fields, so the rule for where they
come from needs a record outside one spec.

## Decision

1. **The suite is the source.** `features`, `level` and `description` come from
   the test run: annotations, reporter options, or the suite's own glob map. A
   map in a site's configuration may fill in a result that says nothing. It
   never changes one that says something.
2. **The fields are optional within v1.** They are added to `canary.run/1` and
   `canary.site/1` and never to a `required` list. Absent means "not reported",
   so a feed that never used these names stays valid, and a suite that uses none
   of them sends the request it always sent.
3. **Silence and "none" stay different.** No `features` key means the suite said
   nothing. `features: []` means the test covers no feature. No producer or
   reader may turn one into the other.
4. **What is unmapped is always shown.** A reader counts tests with no features
   in a row of their own. With no features reported at all, it says how to
   report them instead of drawing a grid of "not tested".

## Consequences

### Positive

- The mapping is reviewed in the same pull request as the test it describes.
- A project adopts the fields one at a time, and its gaps are visible meanwhile:
  the reporter logs one line per delivered run saying what is and is not
  reported.

### Negative

- A project that reports nothing gets a mostly empty matrix until it adds
  annotations or a map. That is accurate, but it is work for the project.
- Levels and feature slugs are free text, so two suites can spell one level two
  ways. A reader shows both rather than guessing.

### Neutral

- The 500-character cap on a description is the reporter's, not the contract's.
  Another producer's longer text is no reason to refuse a feed.
- A Playwright suite that already used a `description` annotation starts sending
  it.

## Alternatives Considered

- **A mapping owned by the dashboard.** No change to any suite, but it goes
  stale out of sight of the people who change the tests.
- **Infer the feature from the path or title.** It works until a file moves, and
  a wrong guess looks exactly like a real answer.
- **Required fields in a v2.** Every producer would have to change at once, and
  a project with nothing to say would have to invent a value.
