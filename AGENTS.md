# Canary Knowledge Map

## Project Overview

Canary is an AI-powered test automation agent. It turns plain-language
requirements into framework-aware test code, and it checks how much an existing
suite really proves.

This file holds the rules you need every time. Open a linked guide only when the
task touches it.

## Where to look

| You are working on                                 | Read                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| Finding the module that owns something             | [Repository structure](docs/guides/repository-structure.md)                |
| Harness gates, ratchets, baselines, a red CI check | [Harness dependency surface](docs/guides/harness-dependency-surface.md)    |
| Roadmap rows, issue links and labels               | [Harness dependency surface](docs/guides/harness-dependency-surface.md)    |
| The detail or reason behind a rule in this file    | [Contributor rules in full](docs/guides/contributor-rules.md)              |
| Canary or harness: which tool owns it              | [Harness + Canary Integration](docs/guides/harness-canary-integration.md)  |
| A check that passed when it should not have        | [False-green detection](docs/knowledge/gates/false-green-detection.md)     |
| What the arch baseline numbers mean                | [Arch baseline semantics](docs/knowledge/gates/arch-baseline-semantics.md) |
| Past decisions                                     | [ADRs](docs/knowledge/decisions/)                                          |
| How the engine works, with diagrams                | [Wiki](docs/wiki/Home.md)                                                  |
| Current work                                       | [Roadmap](docs/roadmap.md), [State](docs/CANARY_STATE.md)                  |
| Lessons learned                                    | [Learnings](docs/CANARY_LEARNINGS.md)                                      |

## Repository Structure

| Path                  | What it is                                                                            |
| --------------------- | ------------------------------------------------------------------------------------- |
| `ts/`                 | The TypeScript engine and its tests. The CLI starts at [ts/src/cli.ts](ts/src/cli.ts) |
| `npm/`                | The published runtime CLI and reporters. It never depends on harness                  |
| `agents/skills/`      | Skills and their shared library. `skills` may import `skills-lib`, never the reverse  |
| `.claude-plugin/`     | The Claude Code plugin manifest                                                       |
| `harness.config.json` | Architecture layers and gate config. Layers bind on the first match, by filename      |
| `.github/workflows/`  | CI. Required checks are listed in `.github/required-checks.json`                      |

## Branch Hygiene Before Code Changes

`main` is protected. Every change needs a branch and a pull request, even a
one-line doc fix.

1. Run `git branch --show-current` before editing.
2. On `main`, create a branch named as below, say so, and carry on. Never edit
   on `main` itself.
3. On a working branch, carry on.

### Review before you push

Passing gates are not a review. Before the first push of anything beyond docs,
comments or copy, in this order:

1. Pass the local gates, then commit without pushing.
2. Run the review and resolve phases of the
   [`review-and-merge` skill](agents/skills/claude-code/review-and-merge/SKILL.md)
   (`/canary:review-and-merge` in Claude Code): a correctness review and an
   adversarial one, canary's own checks when tests changed, and design-craft
   when something people look at changed.
3. Fix what they find, with regression tests, and rerun the gates.
4. Commit the fixes, push and open the PR. Stop there unless you were asked to
   merge.

No harness installed? Get both reviews from any reviewer who didn't write the
change, and say in the PR what you couldn't run.

### Branch Naming

`<prefix>/<kebab-case-slug>`, with a slug of 60 characters or less. Prefixes:
`feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `test/`, `perf/`. Add the issue
number when there is one, like `fix/23-classifier-timeout`. `main`, `release/*`,
`dependabot/**` and `harness/*` are exempt.

Clean up branches with `node scripts/branch-prune.mjs` (ADR 0022), not
`git branch -d` in a loop. We squash-merge, so `git merge-base --is-ancestor`
calls every merged branch unmerged. Check the PR state and `git cherry` instead.

## Conventions

- **Public repo.** No client or company names, internal domains, or consumer
  repo names, issue numbers or suite names. Use `ACME` in examples and cite the
  canary-side issue. This covers issue and PR titles and bodies too, so don't
  copy a name over from an existing issue. Company content lives in a private
  overlay. The leak gate checks this.
- **Removing a surface?** When a CLI command, module or env var goes, grep the
  whole tree, fix the docs in the same change, and add a row to
  `scripts/check_removed_symbols.mjs`.
- **Ignore files** sit next to what they ignore, not in the root `.gitignore`.
- **Names:** claim a `canary-*` name in
  [the naming registry](docs/naming-registry.md) before using it anywhere.
- **`Tier-0`** means deterministic, no network and no agent, all three. No other
  tier number has a repo-wide meaning.
- **Diagrams** are Mermaid blocks in the wiki page they explain. Update them in
  the PR that changes the behavior.
- **Leak Gate `startup_failure` with zero jobs** means repo Actions policy 25882
  needs checking. Never `--admin` past it.

## No silent abstention (the denominator rule)

**A check that verified zero items has abstained, not passed.** Canary once ran
broken in a consuming repo for about 7 weeks while everything reported green
(#508).

Every gate, doctor check and analysis command must:

1. **Report its denominator:** how many items it verified.
2. **Make zero loud:** exit `3` for a gate, an unmissable warning for an
   advisory command. "Skipped" never counts as "passed".

Two traps:

- The denominator is not the finding count. Zero flaky tests in 500 runs is
  clean; zero in zero runs is no measurement.
- Unknown is not zero. If a surface can't tell its denominator, it reports
  unknown and does not abstain.

Adding a gate? It isn't done until the
[new-gate checklist](docs/guides/contributor-rules.md) is.

## Dogfood every new feature

A new command or skill isn't done until canary uses it on itself, the way its
guide tells users to. In CI, that means its own workflow or job. Follow the
dogfooding checklist in the
[contributor rules](docs/guides/contributor-rules.md).

## Test design

Test first. Then four rules, each learned the hard way
([why, for the first three](docs/guides/contributor-rules.md)):

1. Every option with a default needs a test that omits it.
2. Anything written to disk needs a test that it gets removed or expires.
3. Output that grows with its input needs one test at a realistic large size.
4. No wall-clock limits. They flake under load. Assert work counts, or how the
   work scales with input size.

## Development Workflow

### First-time clone setup

```bash
git config core.hooksPath .githooks              # relative, so each worktree runs its own hook
python3 -m pip install -r requirements-dev.txt   # pytest, for tests that spawn it
```

### Secrets

Never write a secret's value into a file, a log, a commit or a message. Names
are fine; values are not.

| Where                     | What                                                   |
| ------------------------- | ------------------------------------------------------ |
| GitHub repo secrets       | `CANARY_PROPRIETARY_DENYLIST`, `HONEYCOMB_API_KEY`     |
| GitHub `Production` env   | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`   |
| 1Password, `Canary` vault | the same values for local use, read through `.env.tpl` |
| npm                       | none: releases use trusted publishing (`release.yml`)  |

Locally, run a command with its secrets through the committed template. It holds
`op://` references only, and nothing is written to disk:

```bash
op run --account my.1password.com --env-file=.env.tpl -- <command>
```

A new secret gets a line in `.env.tpl` and a row here. Don't keep a plain
`.env`: it goes stale, and nothing lists what it holds.

### Quality gates

There are four. Run them from `ts/`, one at a time, so a failure can't hide in a
chain:

```bash
cd ts
npm run build         # tsc -p . + copy-data
npm run typecheck     # src + test
npm run format:check  # prettier: ts sources, workflows, AGENTS.md
npm test              # vitest run --coverage
```

The four gates don't cover everything CI blocks on:

- Changed code? Also run the perf, arch and entropy ratchets before you push.
  The [harness guide](docs/guides/harness-dependency-surface.md) explains them,
  and `harness-quality.yml` (perf, entropy) and `harness.yml` (arch) in
  `.github/workflows/` have the exact commands.
- Changed tests? From the repo root, run both strict linters:

  ```bash
  node agents/skills/claude-code/blackhawk/scripts/cli.mjs ts/test ts/src agents/skills/test \
    npm/scripts/__tests__ site/e2e --strict
  node agents/skills/claude-code/savant/scripts/cli.mjs ts/test ts/src agents/skills/test \
    npm/scripts/__tests__ site/e2e --strict
  ```

- Changed `npm/`? Run `npm run test:coverage` there.
- Changed `agents/skills/`? Build `ts/` first, then run its own `test`,
  `typecheck` and `format:check`.
- Changed Markdown? CI runs `markdownlint-cli`.
- There is no `lint` gate and no ESLint, by decision. The repo root has no
  `package.json`; ignore any you find there.

### CHANGELOG entries

A `feat`, `fix`, `perf` or breaking (`!`) PR adds a bullet to `CHANGELOG.md`
under `## [Unreleased]`, in `### Added`, `### Changed` or `### Fixed`. Cite the
**issue** number, not the PR. To opt out, put this in the PR body, with a
reason:

```text
Changelog: none — <reason>
```

Parallel PRs conflict here, because each adds to the same section. Combine
related work into one PR. If two still conflict, keep both entries.

### Merging

- Queue your own PR once its checks are green:
  `gh pr merge <N> --auto --squash`. The merge queue brings it up to date, so
  don't use `--admin`, `gh pr update-branch` or a merge script.
- Review an outside contributor's PR line by line, and record the verdict,
  before you queue it.

### Releasing

1. Run `node scripts/bump-version.mjs <version>`, date the CHANGELOG section,
   and merge that as a `chore(release)` PR.
2. Wait for `main` to go green on that commit.
3. Get the maintainer's OK, then push a `v<version>` tag on that commit. The tag
   publishes to npm, and that can't be undone.
4. It's released once `npm view` shows the new version.

## Integration with Harness

### Composition

Canary and harness work together. `harness-tdd` owns the failing test first,
`/canary-write-test` writes it, `harness:test-craft` audits it, and
`/canary-review-test` promotes it. The slash command is the canonical name for a
capability.

### Harness dependency surface

Our CI gates use the harness CLI, pinned to a major by `HARNESS_CLI` in each
workflow. The shipped CLI in `npm/` does not. Which command runs where, how the
ratchets work, and how to read a red check are in the
[Harness dependency surface](docs/guides/harness-dependency-surface.md) guide.

- Measure ratchets in a fresh worktree, never in your working directory.
- Never raise a baseline to get to green.

### Trusted MCP hierarchy

Stop at the first that fits:

1. **harness:** `mcp__harness__*` tools and harness skills.
2. **canary:** the canary MCP bundle and `canary-*` skills, for anything about
   tests.
3. **Third-party MCP:** only when neither covers it.

The `prefer-first-party-mcp` hook reminds you. It never blocks.
