---
number: 0057
title: What a result ran against is a claim canary can only lower
date: 2026-12-28
status: accepted
tier: large
source: docs/changes/ran-against/proposal.md
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0057 — What a result ran against is a claim canary can only lower

**Status:** accepted **Date:** 2026-12-28 **Deciders:** the maintainer,
approving the ran-against spec (`docs/changes/ran-against/proposal.md`) and its
plan **Related:** ADR 0056 (a cell measures coverage, not health), which this
extends; ADR 0030 (the run-history schema)

## Context

A mocked test and a live run look the same in a results file.
`canary coverage-map` marks a cell `covered` when a test ran, whatever it ran
against, so a journey can read as covered when nothing touched the real system.
Reading the test code can find a mock, but it can't prove there wasn't one. Only
the team knows what a run pointed at.

## Decision

1. **The team states it.** A run, or one Playwright test, can be labelled
   `live`, `fake-backend` or `mocked`. No label means unknown, and unknown never
   counts as a live pass.
2. **Canary can lower a label and never raises one.** A `live` result is
   disputed when its test file has a mock in it, and unknown when that file
   can't be read.
3. **The weaker label wins.** When a test and its run both have one, the order
   is `live`, `fake-backend`, `mocked`. A test label that isn't valid is
   unknown, and doesn't fall back to the run's.
4. **It never changes a cell's state.** `covered` keeps its meaning from
   ADR 0056. Journeys that passed live are a second number in the report, and
   `null` when no result is labelled.
5. **The check runs when the report is built, and isn't stored.** Records keep
   what the team said, so a better check can judge old results again.

## Consequences

- A repo with no labels sees one new line in the report, and nothing it had
  before changes.
- The check reads the test file only. A mock in a shared fixture, a setup file
  or a config is missed, and so is a base URL that points at a fake server.
- The check reads today's file. If a mock was removed after the run, the old
  result reads as live until the next run or until it leaves the window.
- A live test that fakes one outside service reads as disputed, even when the
  rest is real.
- Mock patterns cover JavaScript, TypeScript and Python. A `live` label in any
  other language stands, and the report lists the file as not checked.
- The remote history store has no column for the label, so `history record`
  prints a note when it can't keep one.
