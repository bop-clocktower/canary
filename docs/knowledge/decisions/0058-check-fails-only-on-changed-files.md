---
number: 0058
title: check fails only on findings in changed files
date: 2026-12-31
status: accepted
tier: large
source: docs/changes/proof-first/proposal.md
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0058 — `check` fails only on findings in changed files

**Status:** accepted **Date:** 2026-12-31 **Deciders:** the maintainer,
approving the proof-first spec (`docs/changes/proof-first/proposal.md`)

## Context

A real suite has a backlog. A gate that fails on all of it gets turned off, and
an advisory report gets ignored. A baseline file solves this, but someone has to
write it, commit it and keep it current.

## Decision

1. **The changed file decides.** With `--base`, a finding fails the run only
   when its file changed since the branch left the base. The rest are one count.
2. **It always scans everything.** The base decides what can fail, not what is
   read, so the older count is real.
3. **An unusable base makes every finding count,** and the report says why. The
   other choice, passing, would turn a shallow checkout into a silent green.
4. **A changed lockfile or test config is only a notice.** It can affect any
   test, but failing a dependency bump on the whole backlog would get the gate
   turned off.
5. **No answer is exit 3.** That is zero tests read or a crashed check, unless
   another check has a new finding. Then it is 1.

## Consequences

- Teams can turn it on with a backlog and no baseline file.
- Touching a file with an old finding makes that finding yours. `--baseline`
  lets it pass.
- A PR that breaks an unchanged test by editing the code it uses isn't caught.
  The guide says so, and a full run on `main` catches it.
- CI has to fetch the base. Without it the gate is stricter, never looser.
