---
number: 0059
title: check runs the shipped detectors instead of porting them
date: 2026-12-31
status: accepted
tier: large
source: docs/changes/proof-first/proposal.md
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0059 — `check` runs the shipped detectors instead of porting them

**Status:** accepted **Date:** 2026-12-31 **Deciders:** the maintainer,
approving the proof-first spec (`docs/changes/proof-first/proposal.md`)
**Related:** ADR 0055 (a skill that replaces a bundled one must declare it)

## Context

Canary already has tested detectors for weak tests, order dependence, clock
dependence and removed tests. One is in the engine and three are skill scripts.
Porting the three is about 7,000 lines, and people run them on their own today
with options `check` doesn't have.

## Decision

1. **`check` calls what exists.** `vacuity` calls the engine's scanner. Each
   skill detector will be started as its own process and read through its
   `--json` output.
2. **It runs the copy that ships with canary,** never one from an overlay or the
   repo. Otherwise a PR could replace the detector that checks it.
3. **Existing baseline files work unchanged.** Each names the tool that wrote
   it, and `check` uses that to match it. A file no detector owns is exit 2.
   `removed-tests` takes none: its record is the ledger,
   `.canary/quarantine.json`, and `check` never writes it.
4. **Detectors are added one PR at a time:** `vacuity`, `isolation`, `time-dep`,
   then `removed-tests`.

## Consequences

- `check` and the detector on its own report the same findings, because it is
  the same code.
- Each skill detector will add one process to a run.
- The old commands keep their stdout and exit codes. `vacuity-check` prints a
  note on stderr that names `canary check`.
