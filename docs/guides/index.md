# Guides

Practical, focused guides to Canary's components and contracts. Each guide
explains _what_ a piece does, _how_ it plugs into the pipeline, and _how to
drive it_ from the CLI or programmatically. For agent-invokable workflows
(generate a test, promote a test, add a framework), see
[Agent Skills](../../agents/skills/README.md).

## Available Guides

### [Orchestrator Guide](./orchestrator.md)

The central execution engine. Walks the three-stage pipeline (classify →
recommend → generate), the registry-driven framework selection, pluggable LLM
providers, and the generated-test conventions.

**Best for:** Understanding how a natural-language prompt becomes a test file.

### [Framework Registry Guide](./framework-registry.md)

The single source of truth for which testing frameworks Canary supports. Covers
the entry schema, the classifier↔registry contract, the lookup surface
(`get_by_category`, `get_preferred_by_category`, `find_by_name`,
`match_by_language`), and how categories form the public contract between
classifier and recommender.

**Best for:** Adding, deprecating, or auditing framework support.

### [Company Knowledge Guide](./company-knowledge.md)

Configuration system for grounding AI generation in internal context —
Confluence spaces, Jira projects, internal doc URLs, MCP servers, and Claude
Code skill slugs. Covers the three-source merge cascade (org defaults →
project-local → env override), interactive scaffolding, MCP validation, and the
`--- COMPANY KNOWLEDGE ---` prompt injection format.

**Best for:** Setting up or debugging `.canary/company.json` in a project.

### [Adoption Signals Guide](./adoption-signals.md)

A local, read-only report of passive adoption signals (merges over unaddressed
findings, suppressions, gate, degradation, findings per PR) computed from
guardian analysis records. Sends nothing anywhere.

**Best for:** Seeing whether a repo is acting on guardian findings.

### [Tracked Overlays Guide](./tracked-overlays.md)

The `canary overlay add/update/list/remove` command group for tracking a
downstream skills overlay as a git clone under `~/.canary/overlays/`. Covers the
source grammar, the skill-discovery precedence tier
(`bundled < overlay < global < local`), freshness/update semantics, and the
`overlays.json` registry.

**Best for:** Installing and keeping a downstream overlay current without
hand-copying skill directories.

### [Harness + Canary Integration Guide](./harness-canary-integration.md)

The routing and ownership contract for running the canary plugin and the harness
toolkit together. Covers skill double-registration (`/canary-X` vs
`harness:canary-X`) and which to prefer, a canary-vs-harness skill
disambiguation matrix, the config-ownership map (`harness.config.json` vs
`.canary/` vs `pyproject.toml`/`package.json`), the `roadmap.md` ↔
`CANARY_STATE.md` ledger roles, and the "what is the merge gate" answer.

**Best for:** Deciding which tool owns a setting or which skill to invoke when
both are installed.

### [Mission Briefing Guide](./mission-briefing.md)

`canary briefing` — turns a diff into a test charter for a human tester. Covers
the three-surface split (gate verdict vs test code vs charter), the facts the
CLI derives from the guardian's Tier-0 scoping and coverage, the honesty rules
(coverage unknown, abstention, no gate vocabulary), and the `BriefingFacts` JSON
shape.

**Best for:** Handing a reviewer or tester a diff-shaped plan to work through.

### [Order Guide](./order.md)

`canary order` — orders a suite's test files so the likeliest to fail run first,
from run history and the diff. Covers the additive score and its reason strings,
the three modes and cold start, and the permutation guarantee.

**Best for:** Surfacing a failure in minute one of a long suite instead of hour
three.

### [Critical Areas Guide](./critical-areas.md)

`canary critical-areas` — ranks tracked source files by churn, importers and
coverage, and writes the map `canary-katana` alarms against.

**Best for:** Giving katana real critical-area data in a fresh worktree.

### [Release Dossier Guide](./release-dossier.md)

`canary manhunter` — assembles run history, guardian coverage tiers and
findings, ci-ready, the katana ledger, a sweep report and a hand-kept escape log
into one release dossier. Every dark source is named, a Worth-your-eyes list
says what to look at, and a sha256 content digest (checked with `verify`)
detects later edits.

**Best for:** Answering "is the evidence for this release complete, and what
should I look at?" as a release checklist item.

### [Incident to Regression Test Guide](./incident-to-regression-test.md)

`canary judomaster` — turns a pasted V8 or CPython stack trace into a regression
brief for `/canary-write-test`, then grades the generated test by running it. A
test counts as `reproduced` only when it fails with the incident's error
signature; a first-run pass is flagged as vacuous.

**Best for:** Converting an escaped defect into a regression test that was
watched failing for the right reason.

### [Property Test Generation Guide](./property-test-generation.md)

`canary-harley` — proposes ranked, heuristic candidate invariants from the
function signatures in one TypeScript or Python file. It writes a seeded
fast-check or Hypothesis test only for a candidate a human confirmed with
`--confirm`.

**Best for:** Getting a first property test for a parser, serializer, encoder or
validator without writing an unconfirmed invariant into the suite.

### [Rewind Guide](./rewind.md)

`canary rewind` — reruns one failed test from run history at its recorded
commit, in a scratch worktree. Covers the per-dimension fidelity table (restored
/ not-restored / not-recorded), repeat classification, nearest green, and every
abstention reason.

**Best for:** Asking "does this old failure still reproduce, and how faithfully
was it replayed?"

### [History Gaps Guide](./history-gaps.md)

`canary history gaps` — reports which run-history consumers the store on disk
actually feeds, per required field with denominators, and abstains loudly on a
missing or empty store. Covers the status rule, the consumer table and the known
gap list.

**Best for:** Asking "why is this history-backed report empty or one bucket?"

### [Audit Evidence Export Guide](./audit-evidence-export.md)

`canary evidence export` — writes one evidence pack for a time window from saved
batwoman reports, the katana ledger, run history and the `ci-ready` score, with
each item mapped to the controls it supports. Covers the window, the five source
states, the control catalogue and why an empty control still prints.

**Best for:** Handing an auditor or a procurement reviewer the record of what
ran, without claiming a control is met.

### [CI Audit Guide](./audit.md)

`canary audit` reads downloaded CI results and shows wait time, machine time and
the tests that more than one job ran. Covers the folder layout, how to download
it from GitHub, comparing before and after, and what it can't catch.

**Best for:** Asking "what is our CI time buying, and what runs twice?"

### [PR Check Guide](./check.md)

`canary check` finds tests that pass without proving anything, and fails a PR
only on the ones in files it changed. Covers the base in CI, baselines, exit
codes and what it can't catch.

**Best for:** Stopping new weak tests without fixing every old one first.

### [Verify Guide](./verify.md)

`canary verify --list` shows which critical journeys a PR touches and which
tests can prove they still work. It can't run them yet. Covers the config, what
a PR can and can't change, and exit codes.

**Best for:** Asking "which of the flows that matter does this PR touch?"

### [Coverage Map Guide](./coverage-map.md)

`canary coverage-map report` lists every deployable in the tree from framework
markers, places tests on journeys and depths, and prints the map with every
denominator. Covers the manifest, templates, unmapped and unclassified
deployables, and unplaced tests.

**Best for:** Asking "which journeys have no browser test?" in any repo shape,
including apps outside the workspace.

### [Repository Structure](./repository-structure.md)

What each module, skill and workflow does, in detail. `AGENTS.md` has the short
map.

**Best for:** Finding the file that owns a behavior.

### [Harness Dependency Surface](./harness-dependency-surface.md)

Which harness commands CI runs, how the ratchets and baselines work, how to read
a red check, and the rules for roadmap rows.

**Best for:** Fixing a red harness check or bumping the harness CLI.

### [Contributor Rules in Full](./contributor-rules.md)

The detail and reasons behind the rules in `AGENTS.md`, plus the new-gate
checklist.

**Best for:** Adding a gate, or asking why a rule exists.

### [LLM Providers Guide](./llm-providers.md)

**Removed in v3.0.** The `agent/llm/` provider layer was deleted — there are no
providers to configure and no API key to set. LLM work runs through your Claude
Code session via the plugin. The guide is kept as a removal note pointing to the
current model.

## Related

- [Agent Skills](../../agents/skills/README.md) — agent-invokable workflows in
  the SKILL.md format
- [Architecture Deep-Dive](../wiki/Architecture-Deep-Dive.md) — module-by-module
  internals
- [Harness Engineering Integration](../wiki/Harness-Engineering-Integration.md)
  — how Canary plugs into the harness toolkit
- [Roadmap](../roadmap.md) — what's planned and what's in flight
