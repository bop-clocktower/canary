# Canary: open source AI agent for test automation

![Canary: Describe it. Canary tests it.](docs/assets/readme-banner.jpg)

![version](https://img.shields.io/badge/version-12.1.0-F7C325?style=flat-square&labelColor=121214&color=F7C325)
![node](https://img.shields.io/badge/node-22+-F5F5F5?style=flat-square&labelColor=1C1C1C&color=2E2E2E)
![tests](https://img.shields.io/badge/tests-passing-2FD27A?style=flat-square&labelColor=1C1C1C&color=1C1C1C&logoColor=2FD27A)
![frameworks](https://img.shields.io/badge/playwright_·_vitest_·_pytest-F7C325?style=flat-square&labelColor=DDA00F&color=F7C325)
![license](https://img.shields.io/badge/license-MIT-555?style=flat-square&labelColor=1C1C1C&color=2E2E2E)

**Canary** is an open source AI agent for test automation and QA. It turns plain
English into tests for Playwright, Vitest, Pytest and k6, reviews and fixes the
tests you have, tracks down flaky ones, and catches AI-generated tests that
prove nothing. Use it as a CLI, an MCP server or a Claude Code plugin.

## 🚀 Features

- **Intent Classification:** Automatically detects if you need E2E, API, Unit,
  or Performance tests.
- **Framework Recommendation:** Suggests the best-in-class tool (Playwright,
  Vitest, Pytest, k6) based on your needs.
- **Code Generation:** Produces production-ready test scripts following industry
  best practices.
- **Test Intelligence:** CI-readiness scoring, risk-based prioritization,
  edge-case discovery, flake detection/healing, and fleet-wide health analytics
  across suites — see [Usage](#-usage) for the full catalog.
- **Coverage map:** is every journey covered at every depth (unit, api, ui_e2e,
  manual, perf, a11y)? `canary coverage-map report` grades coverage, not health:
  a failing test keeps its cell covered and marks it. Its discovery lists every
  deployable in the tree, unlike the backlog view of `canary-critical-areas`,
  which ranks what to test next.
- **CLI-First:** Simple terminal interface for seamless developer workflow.

## 🛠 Installation

> Canary installs from **npm** as `canary-test-cli`, and that is the only
> registry it publishes to. There is no PyPI package and none is planned — the
> engine has been TypeScript since v6.0.0, so `pip` and `pipx` have nothing to
> install. Canary still _generates_ Pytest suites; it just no longer runs on
> Python itself.

### Volta (recommended)

```bash
volta install canary-test-cli@latest
```

Puts `canary` on your PATH with the TypeScript engine bundled in. Volta handles
version pinning and per-project switching automatically.

> **Requires Node 22 or newer.** Node 18 and 20 are both past end-of-life, and
> the bundled engine is only ever built and tested on 22 — see
> [#559](https://github.com/bop-clocktower/canary/issues/559). No per-platform
> build: the package is pure JavaScript with no `os`/`cpu` restrictions, so
> Linux, macOS (Apple Silicon and Intel), and Windows all run the same artifact.

### mise

```bash
mise use -g npm:canary-test-cli@latest
```

Adds `canary` to your global `mise` tool manifest alongside things like `node` —
`mise up` will then keep it current the same way it updates any other
mise-managed tool.

### npm / npx

```bash
npm install -g canary-test-cli@latest
# or one-shot:
npx -p canary-test-cli canary vacuity-check path/to/tests
```

### From source

```bash
git clone https://github.com/bop-clocktower/canary.git
cd canary
npm --prefix ts ci && npm --prefix ts run build    # build the TypeScript engine
npm --prefix npm ci && npm --prefix npm run build  # stage it into the CLI package
node npm/bin/canary.js --version                   # run it in place
```

To put the local build on your PATH as `canary`, link it from inside the package
directory — `npm --prefix npm link` will not work, because `--prefix` retargets
npm's _global_ prefix rather than the package being linked:

```bash
cd npm && npm link
```

### Claude Code plugin

Canary ships as a Claude Code plugin: agents, skills, and a suite of `/canary-*`
slash commands, plus the `canary-mcp` MCP server. The exact list is
[.claude-plugin/plugin.json](.claude-plugin/plugin.json). See [Usage](#-usage)
below for the full surface organized by use case, or the exhaustive catalog in
[docs/guides/agent-skills.md](docs/guides/agent-skills.md). Add it as a local
marketplace:

```bash
/plugin marketplace add https://github.com/bop-clocktower/canary#latest
/plugin install canary@bop-clocktower
```

`#latest` follows the floating tag that each stable release moves, so you get
releases rather than every commit to `main`, and the version number names the
code you run. The session siren alerts on a new release, not on new commits.

Or, if you've already cloned the repo:

```bash
/plugin marketplace add /path/to/canary
/plugin install canary@bop-clocktower
```

> **Note:** the install syntax is `<plugin-name>@<marketplace-name>`. The
> `canary` plugin ships from the `bop-clocktower` marketplace, so the `@`
> qualifier reads as `canary@bop-clocktower`.

No separate API key is required. The plugin runs through Claude Code's own
session authentication.

## 🧹 Uninstalling

A full install scatters artifacts across several locations, and removing the CLI
is the smallest part of it. Removing the binary alone leaves the plugin
registered, the marketplace cloned, and every overlay on disk — so this section
mirrors the Installation section above: one removal path per install path,
followed by the shared state none of them touch.

**Start with `canary uninstall`.** It enumerates the whole footprint, removes
what it safely can, and prints the exact command for everything it cannot:

```bash
canary uninstall --global     # overlays + orphaned plugin caches
canary uninstall --project    # .canary/, generated reports, .mcp.json entry
canary uninstall --all        # both
```

Nothing is removed until you add `--apply` — a bare run is always a dry run. A
scope flag is required, because the same command inside a repo could reasonably
mean "off my machine" or "out of this project".

Two things it deliberately never does: it will not delete the plugin cache that
Claude Code is currently registered against (that would break your editor — run
`/plugin uninstall` first, then re-run and it sweeps as an orphan), and it will
not remove `tests/generated/` or `.canary/quarantine.json` unless you pass
`--include-generated`, since those can hold work you have not promoted. It also
cannot remove its own binary or deregister the plugin; those are steps 1 and 2
below, and it prints them for you.

The rest of this section is the manual path — what `canary uninstall` reports,
and what to do when you no longer have the CLI to run it.

### 1. Remove the CLI

Whichever way you installed it:

```bash
volta uninstall canary-test-cli          # Volta
mise unuse -g npm:canary-test-cli        # mise
npm uninstall -g canary-test-cli         # npm
```

`npx` leaves nothing installed, so there is nothing to remove — clear npm's
cache (`npm cache clean --force`) only if you want the download gone too. For a
from-source install, `cd npm && npm unlink -g canary-test-cli` undoes the
`npm link`, then delete the clone.

Confirm with `command -v canary`, which should print nothing.

### 2. Remove the Claude Code plugin

Canary cannot deregister itself — plugin registration is Claude Code's own
state, so this half is done from inside Claude Code:

```text
/plugin uninstall canary@bop-clocktower
/plugin marketplace remove bop-clocktower
```

That covers the registration in `~/.claude/plugins/installed_plugins.json` and
the marketplace clone under `~/.claude/plugins/marketplaces/bop-clocktower/`.

> **Stale version caches are not pruned.** Every version you have run stays
> under `~/.claude/plugins/cache/bop-clocktower/canary/<version>/`, and only the
> current one is referenced. Removing the plugin does not sweep the older
> directories; delete the parent directory yourself if you want the disk back.

### 3. Remove overlays

Overlays are tracked, so remove them through Canary while the CLI still exists —
before step 1 if you have not run it yet:

```bash
canary overlay list                      # what is tracked
canary overlay remove <name>             # per overlay
canary overlay remove <name> --force     # ...even with local edits in the clone
```

Each removal deletes the clone under `~/.canary/overlays/<name>/` and its entry
in `~/.canary/overlays.json`. A clone with uncommitted local edits (or one whose
git status cannot be read) is refused rather than deleted — `--force` is the
explicit opt-in to throw that work away. If the CLI is already gone, delete
`~/.canary/` directly — the registry is the only thing that knows about the
clones.

### 4. Remove per-project state

Nothing above touches a consuming repo. In each project where you ran Canary:

| Artifact                | What it is                                                            |
| ----------------------- | --------------------------------------------------------------------- |
| `.canary/`              | project config, `company.json`, quarantine ledger, critical-area data |
| `test-results/reports/` | local run-history store and generated reports                         |
| `tests/generated/`      | tests Canary generated but you never promoted                         |
| `.mcp.json`             | the `harness` MCP server registration (project-level)                 |

Committed tests that were promoted into your suite are yours — they are ordinary
test files with no Canary dependency, and deleting them is a coverage decision,
not an uninstall step.

## 📖 Usage

Every top-level CLI command supports `--help`; run `canary --help` for the full
tree. The tables below group the real surface — CLI, Claude Code slash commands,
and bundled skills — by what you're trying to do. Full per-skill detail (When to
Use, process, escalation) lives in
[docs/guides/agent-skills.md](docs/guides/agent-skills.md).

### I want to write a test

| Tool                               | What it does                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| `/canary-write-test <requirement>` | Claude Code — `canary-test-author` agent generates the test in your session (no API key).      |
| `canary-generate-test` skill       | Classify → recommend → generate pipeline; writes to `tests/generated/` and optionally runs it. |
| `canary recommend "<requirement>"` | CLI, deterministic — framework + reasoning, no key.                                            |
| `canary init <framework>`          | CLI — scaffold a suite (`playwright`, `vitest`, `pytest`, `phpunit`, `k6`).                    |
| `canary run <file> <framework>`    | CLI — execute a generated or existing test file. Exits 1 if the test failed.                   |
| `canary-promote-test` skill        | Once validated, move a test out of `tests/generated/` into the committed suite.                |

### I want to pick a framework

| Tool                            | What it does                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `/canary-pick-framework <need>` | Claude Code — `canary-framework-advisor` agent; recommends only, doesn't write tests. |
| `canary recommend "<need>"`     | CLI, deterministic — same classifier/recommender, no key.                             |

### I want to check CI readiness

| Tool                                              | What it does                                                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/canary-ci-ready [--threshold <depth>]`          | Claude Code — coverage depth, flakiness, assertion quality, critical-path coverage, runtime.                                                                                                      |
| `canary-fail-fast` skill                          | Audits Playwright fail-fast config knobs and prints a loud, categorized CI failure digest.                                                                                                        |
| `canary-test-reporter` skill                      | Playwright JSON results → Markdown + JSON report with pass/fail/flaky/skipped counts.                                                                                                             |
| `canary testtracker push --junit <file…>`         | CLI — push vitest / `node --test` / Newman / Maestro JUnit XML to the TestTracker ingest API (npm install required; see [Ingest Reporter](docs/wiki/Ingest-Reporter.md#other-runners-junit-xml)). |
| `canary testtracker push-perf --k6-summary <f…>`  | CLI — push a k6 `handleSummary` run to TestTracker's perf-reports route (npm install required; see [Ingest Reporter](docs/wiki/Ingest-Reporter.md#k6-perf-reports-canary-testtracker-push-perf)). |
| `canary history summary` / `canary history flaky` | CLI — recent-run summary / flake leaderboard for one suite, ranked on the worse of the retry-flake and cross-run flip rates (#604).                                                               |

### I want to find what to test

| Tool                                              | What it does                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/canary-critical-areas [--diff <diff>] [--save]` | Claude Code — risk-rank areas by churn, dependents, and business-critical signals. |
| `/canary-edge-cases <feature\|fn\|test file>`     | Claude Code — surfaces edge cases across six categories, scaled to skill level.    |
| `/canary-failure-impact <test\|fn\|path>`         | Claude Code — traces downstream blast radius of an undetected failure.             |

### I want to fix a failing or flaky test

| Tool                                           | What it does                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `/canary-debug-flake <test\|log\|description>` | Claude Code — `canary-flake-hunter`; intermittent failures only.               |
| `/canary-heal-test <file> [error output]`      | Claude Code — `canary-test-healer`; consistently-failing tests only.           |
| `canary flake-check <path>`                    | CLI, deterministic — flags sleeps, random values, timestamp deps, no LLM.      |
| `canary heal-test <path>`                      | CLI, deterministic — auto-fixes sleeps/missing-awaits; selectors flagged only. |
| `canary trace-outline <trace.zip>`             | CLI, deterministic — last DOM in a Playwright trace, page text masked.         |

### I want to review test quality

| Tool                                      | What it does                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/canary-review-test <file\|description>` | Claude Code — `canary-test-reviewer`; brittleness, anti-patterns, coverage gaps.                                                                 |
| `canary review-test <path>`               | CLI, deterministic — static lint only, no LLM.                                                                                                   |
| `canary vacuity-check <path>`             | CLI, deterministic — passing tests that prove nothing; `--baseline` ratchets.                                                                    |
| `canary check [path] --base <ref>`        | CLI, deterministic — fails a PR on new test problems in the files it changed; older ones are only counted.                                       |
| `canary verify --base <ref>`              | CLI, deterministic — runs the tests of the critical journeys a PR touches and says which are proved; `--list` runs nothing.                      |
| `canary ci-ready`                         | CLI, deterministic — five CI-readiness checks; missing inputs skip, never pass.                                                                  |
| `canary inventory [testDir]`              | CLI, deterministic — writes `.canary/test-inventory.json` for `ci-ready`.                                                                        |
| `canary critical-areas`                   | CLI, deterministic — writes `.canary/critical-areas.json` for `canary-katana`.                                                                   |
| `canary coverage-map report`              | CLI, deterministic — every journey x depth graded from test results (covered, stale, skipped, waived, gap, unknown); lists unmapped deployables. |
| `canary audit <folder>`                   | CLI, deterministic — where CI time goes and which tests more than one job ran, from downloaded results.                                          |
| `canary briefing [--diff <f>]`            | CLI, deterministic — a test charter for a human tester; advisory, never a gate.                                                                  |
| `canary scaling-curve [points]`           | CLI, deterministic — growth exponent of cost vs input size (`--run` drives k6).                                                                  |
| `canary permission-matrix <model>`        | CLI, deterministic — role × tenant × endpoint authz tests from a declared grid.                                                                  |
| `canary promote-check <file>`             | CLI, deterministic — may this generated test enter the committed suite?                                                                          |

### I want to run the full pipeline

| Tool                                                       | What it does                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `/canary-test-pipeline [--continue] [--threshold <depth>]` | Claude Code — chains critical-areas → edge-cases → failure-impact → write-test → ci-ready, looping until green. |

### I want to gate a PHP app's security posture

| Tool                                  | What it does                                                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary php floor [--php-version v…]` | CLI gate — fails a runtime below its branch's patched floor (PHP2Shell, CVE-2026-109618/109619); unprovable versions skip.                          |
| `canary php audit [--dir <path>]`     | CLI gate — `composer audit` over `composer.lock`; advisories and abandoned packages fail; a missing or 0-package lockfile exits 3, naming its path. |

PHPUnit and Pest are detected from `phpunit.xml(.dist)`, `tests/Pest.php` and
`composer.json`, and run through the project's own `vendor/bin`.

### I want a per-change PR gate

| Tool                  | What it does                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/canary-pr-guardian` | Claude Code — per-diff test-guardian: fidelity-labeled diff-coverage → sticky PR comment (+ pre-commit), agentless Tier 0 on stock CI, authors missing tests at the desk. See [PR guardian guide](docs/guides/pr-guardian.md). |

### I want fleet-wide health, not a single suite

| Tool                                                                                          | What it does                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary analyze {flaky\|spikes\|area-health\|common-failures\|regression-candidates\|digest}` | CLI — cross-suite fleet health reports; `digest` combines all five.                                                                                                                   |
| `canary analyze gh-flaky --repo <owner/name>`                                                 | CLI — flake signals from GitHub Actions runs (same-SHA flips and reruns to green, read per attempt); names the signatures a zero was verified against, exits 3 when one could not be. |
| `canary history {record\|push\|flaky\|timeline\|summary\|migrate}`                            | CLI — query and manage the per-suite run-history store.                                                                                                                               |
| `canary history record <vitest.json\|playwright.json\|junit.xml> --suite <name>`              | CLI — record a finished run INTO the store (the write side), with run and test durations; fills `area` from `.canary/critical-areas.json` and `failure_category` from error text.     |

### I want to try to break it before a launch

| Tool               | What it does                                                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary-cry` skill | Abuses ordinary user flows the way real people do (double-submit, abandoned flows, a shared machine, a duplicated tab, an expiring token) against a non-prod target and judges by state corruption; `report` ranks the findings with a replay command each. The agent drafts the flows and pauses for you at the gate. |

### I want to watch API changes for test impact

| Tool                      | What it does                                                          |
| ------------------------- | --------------------------------------------------------------------- |
| `canary guardian analyze` | CLI — one-shot API diff for a commit → test impact summary.           |
| `canary guardian watch`   | CLI — poll for new merges and analyze each (local dev / CI fallback). |

### I want to set up or migrate a project

| Tool                                         | What it does                                                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary setup`                               | CLI — **first step in a new repo**: interactive `.canary/company.json` wizard (alias for `canary company-knowledge init`).                         |
| `canary init <framework>`                    | CLI — scaffold a new suite with Gold Standard config. Run bare `canary init` for a setup-vs-scaffold signpost. Unknown framework exits 2 (stderr). |
| `canary migrate [--apply]`                   | CLI — adopt a harness-scaffolded project; dry-run by default.                                                                                      |
| `canary-setup-harness` skill                 | Wire up Harness Engineering guardrails + CI workflows in a new project or fork.                                                                    |
| `canary doctor`                              | CLI — diagnose your Canary setup (npm install required).                                                                                           |
| `canary upgrade`                             | CLI — upgrade Canary to the latest published version.                                                                                              |
| `canary overlay {add\|list\|update\|remove}` | CLI — manage tracked overlay skill sources (npm install required).                                                                                 |

### I want to add a framework, or trace test-to-request calls

| Tool                         | What it does                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `canary-add-framework` skill | Add a framework to Canary's own classifier↔registry, end-to-end.                                           |
| `canary-instrument` skill    | Instrument a Playwright run with OpenTelemetry; emits `run.json` correlating tests to outbound HTTP calls. |
| `canary-misfit` skill        | Inject seeded route-layer faults into a Playwright run; reports a per-flow resilience verdict (advisory).  |

### Ticket, workflow, and company-knowledge integration

| Tool                                     | What it does                                                                                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `canary ticket-update`                   | CLI — post a run comment and/or transition the linked ticket after a run; no linked ticket exits 3. A GitHub ticket (`#12` with `--project owner/repo`) gets the comment only; `--transition-only` on one exits 3. |
| `canary workflow {discover\|show\|init}` | CLI — discover/inspect the Jira or GitHub workflow mapping for a project.                                                                                                                                          |
| `canary company-knowledge {show\|init}`  | CLI — manage pointers in `.canary/company.json`.                                                                                                                                                                   |

### Other

| Tool                        | What it does                                                                |
| --------------------------- | --------------------------------------------------------------------------- |
| `canary version`            | CLI — show Canary version info.                                             |
| `canary skills {list\|run}` | CLI — list discoverable skills / invoke a code-bearing skill's entry point. |

## ⚙️ Configuration

**No API key is required.** Canary runs as a Claude Code plugin and uses your
Claude Code session for any LLM work — there is no separate provider key to set.
Most CLI commands (`recommend`, `init`, `run`, `migrate`, `review-test`,
`flake-check`, `heal-test`, `vacuity-check`, `promote-check`, `ci-ready`) are
fully deterministic and make no LLM calls; they're documented as such above and
in each command's own `--help`.

## 📝 Changelog

See [CHANGELOG.md](CHANGELOG.md) for release history. Per-release notes are also
published on
[GitHub Releases](https://github.com/bop-clocktower/canary/releases).

## 🏗 Architecture

Canary follows a modular pipeline: **User Prompt** → **Classifier** →
**Recommender** → **host LLM (your Claude Code session)** → **Generated Test**

_Generated by Canary — The future of autonomous test engineering._
