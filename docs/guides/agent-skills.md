# Canary Agent Skills

Agent-invokable workflows for Canary, written in the harness-engineering
SKILL.md format. Each skill is a prescriptive, phase-broken procedure with
explicit When-to-Use / NOT-for clauses, success criteria, rationalizations to
reject, examples, and escalation paths.

Skills are _prescriptive_. They tell an agent what to do, when to stop, and what
to refuse. For _descriptive_ documentation (what a component is and how to drive
it), see [Guides](index.md).

## Structure

```text
agents/skills/
├── claude-code/                    # Claude Code skills (43)
│   ├── canary-add-framework/
│   ├── canary-barda/
│   ├── canary-batgirl/
│   ├── canary-batwoman/
│   ├── canary-blackhawk/
│   ├── canary-cassandra/
│   ├── canary-ci-ready/
│   ├── canary-clocktower/
│   ├── canary-company-knowledge/
│   ├── canary-critical-areas/
│   ├── canary-cry/
│   ├── canary-dev-pipeline/
│   ├── canary-edge-case-discovery/
│   ├── canary-fail-fast/
│   ├── canary-failure-impact/
│   ├── canary-fleet-health/
│   ├── canary-generate-test/
│   ├── canary-harley/
│   ├── canary-hawk-dove/
│   ├── canary-instrument/
│   ├── canary-ivy/
│   ├── canary-judomaster/
│   ├── canary-katana/
│   ├── canary-manhunter/
│   ├── canary-misfit/
│   ├── canary-mission-briefing/
│   ├── canary-pr-guardian/
│   ├── canary-promote-test/
│   ├── canary-question/
│   ├── review-and-merge/
│   ├── canary-rewind/
│   ├── canary-savant/
│   ├── canary-screech/
│   ├── canary-shiva/
│   ├── canary-setup-harness/
│   ├── canary-shadow/
│   ├── canary-signal/
│   ├── canary-starling/
│   ├── canary-strix/
│   ├── canary-sweep/
│   ├── canary-test-pipeline/
│   ├── canary-test-reporter/
│   └── canary-unquarantine/
└── README.md                       # this file
```

Skills are organized by host platform. As Canary adds support for additional
agent runtimes (Gemini CLI, Cursor, Codex), sibling directories mirror the same
skill set with platform-specific tool-list adjustments.

## Available Skills

Grouped by what you're trying to do, not alphabetically — see
[README.md's Usage section](../../README.md#-usage) for the CLI and
slash-command entry points.

### Generation & lifecycle

- [`canary-generate-test`](../../agents/skills/claude-code/generate-test/SKILL.md)
  — Generate a framework-appropriate test from a natural-language requirement.
  Routes through classify → recommend → generate, writes the test under
  `tests/generated/`, and optionally executes it. Invoked by
  `/canary-write-test`.
- [`canary-promote-test`](../../agents/skills/claude-code/promote-test/SKILL.md)
  — Move a generated test from `tests/generated/` into the committed test suite.
  Reviews, relocates, drops generation artifacts, and verifies the test runs in
  the project's normal flow.

### Discovery & prioritization

- [`canary-critical-areas`](../../agents/skills/claude-code/critical-areas/SKILL.md)
  — Risk-rank codebase areas by git churn, downstream dependents,
  business-critical signals, and existing coverage depth. Invoked by
  `/canary-critical-areas`; also Phase 1 of `canary-test-pipeline`.
- [`canary-cry`](../../agents/skills/claude-code/cry/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Pre-launch "try to break it" sweep of
  ordinary user flows. This phase ships the deterministic half: `validate`
  checks `.canary/cry/flows.json` and `targets.json`, and `matrix` ranks flows ×
  abuse patterns (double-submit, abandon mid-flow, duplicate tab, token expiry,
  shared machine, stale optimistic UI) into a whisper/shout/scream budget. A
  matrix with zero scenarios abstains instead of reading as clean. Live runs
  arrive later behind ADR 0046's confirmed-manifest gate.
- [`canary-edge-case-discovery`](../../agents/skills/claude-code/edge-case-discovery/SKILL.md)
  — Surface edge cases worth testing across six categories, for a feature
  description, function signature, or existing test suite. Invoked by
  `/canary-edge-cases`; also Phase 2 of `canary-test-pipeline`.
- [`canary-harley`](../../agents/skills/claude-code/harley/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). `propose` reads the function signatures
  in one TypeScript or Python file and prints a ranked, heuristic list of
  candidate invariants (round-trip, idempotence, commutativity and four more).
  `emit` writes one seeded fast-check or Hypothesis test per candidate a human
  confirmed with `--confirm`, and nothing for any other.
- [`canary-failure-impact`](../../agents/skills/claude-code/failure-impact/SKILL.md)
  — Trace the downstream blast radius of a test, function, or code path failing
  undetected; produces a severity label. Invoked by `/canary-failure-impact`;
  also Phase 3 of `canary-test-pipeline`.
- [`canary-mission-briefing`](../../agents/skills/claude-code/mission-briefing/SKILL.md)
  — Turns a PR diff into a test charter for a human tester (verify by hand, edge
  cases cited to changed lines, existing tests, nothing covers). Advisory, never
  a gate; `cli: canary briefing`.

### CI gate & reporting

- [`canary-ci-ready`](../../agents/skills/claude-code/ci-ready/SKILL.md) —
  Analyse a suite for CI readiness across five checks (coverage depth,
  flakiness, assertion quality, critical-path coverage, runtime). Invoked by
  `/canary-ci-ready`; also the gate/convergence check of `canary-test-pipeline`.
- [`canary-fail-fast`](../../agents/skills/claude-code/fail-fast/SKILL.md) —
  Bundled executable skill (`scripts/cli.mjs`). Audits a Playwright config for
  fail-fast knobs and prints a loud, categorized CI failure digest with GitHub
  `::error` annotations, failing the step so a real failure can't be missed.
- [`canary-test-reporter`](../../agents/skills/claude-code/test-reporter/SKILL.md)
  — Bundled executable skill (`scripts/cli.mjs`). Turns Playwright JSON results
  into a Markdown and/or JSON report with pass/fail/flaky/skipped counts.
  Complements `canary-fail-fast` (which aborts early) by summarising the full
  run at the end.
- [`canary-screech`](../../agents/skills/claude-code/screech/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Broken-main siren: reads the cross-run
  history store, decides whether the default branch is red, and emits a one-page
  blast (culprit commit range, failure cluster, owning area,
  quarantine-or-revert recommendation, chat-ready block) as a markdown artifact
  plus a `::error` annotation. The cross-run complement to the two above —
  neither of them can tell that the branch itself went red.
- [`canary-question`](../../agents/skills/claude-code/question/SKILL.md) —
  Bundled executable skill (`scripts/cli.mjs`). Evidence brief for one failing
  test: reads the run-history store, optionally a git diff of the culprit range
  and one Tier-0 detector envelope, and lists the evidence for and against three
  hypotheses (test defect, product defect, environment) in a fixed order. It is
  built not to pick one. Fidelity and denominator are always printed, thin
  samples are bannered, and unreadable evidence is listed under Not checked.
- [`canary-signal`](../../agents/skills/claude-code/signal/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). QA impact digest: reads the run-history
  store and the katana quarantine ledger and emits a markdown digest plus a
  chat-ready block of what testing caught in a window. Every number carries its
  denominator; an empty window abstains and a one- or two-run window carries a
  THIN SAMPLE banner. Emits only, never posts.
- [`canary-batgirl`](../../agents/skills/claude-code/batgirl/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Team quality scorecard: six dimensions
  read from evidence other canary tools record (escaped defects,
  coverage-verified share, closure exercise, unexplained switch-offs, vacuous
  tests, red mainline commits), each admitted because adding green or
  assertion-free tests cannot raise it. Team-level only, no composite, never a
  gate; no dimension assessed abstains with exit 3.
- [`canary-barda`](../../agents/skills/claude-code/barda/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). QA site builder: validates a
  `canary.site/1` feed and writes a self-contained static site (index.html,
  site.json, the seven-panel kit) that runs under `script-src 'self'`. An
  invalid feed builds nothing; zero runs builds but reports ABSTAINED.
- [`canary-starling`](../../agents/skills/claude-code/starling/SKILL.md) —
  Bundled executable skill (`scripts/cli.mjs`). QA site feed composer: reads the
  run-history store, `canary.run/1` files, the katana ledger and a
  `canary ci-ready --json` report and writes one validated `canary.site/1`
  `site.json`. An absent input is a `not-assessed` assessment naming what is
  missing, never an omitted row; a feed that fails validation is never written,
  and a feed with zero runs abstains. Writes only, never deploys.
- [`canary-sweep`](../../agents/skills/claude-code/sweep/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Component-level dedup for axe-core
  accessibility findings: ingests axe JSON from any producer, collapses findings
  by component rather than by page, and emits a WCAG-mapped report with fix
  snippets. A post-processor — it never crawls, discovers routes, or runs a
  browser. Nodes it cannot attribute are counted as unattributed, and a results
  set in which no rule was evaluated abstains instead of reading as clean.
- [`canary-manhunter`](../../agents/skills/claude-code/manhunter/SKILL.md) —
  Release quality dossier (`canary manhunter`). Assembles run history, guardian
  coverage tiers and findings, ci-ready, the katana ledger, a sweep report and a
  hand-kept escape log into one markdown/JSON report with a Worth-your-eyes list
  and a sha256 content digest. Every dark source is named, and the exit code
  says whether the evidence is complete. Emit-only, no network.
- [`canary-judomaster`](../../agents/skills/claude-code/judomaster/SKILL.md) —
  Incident to regression test (`canary judomaster`). Turns a pasted V8 or
  CPython stack trace into a regression brief for `/canary-write-test`, then
  grades the generated test by running it: `reproduced` only when it fails with
  the incident's error signature, and a first-run pass is flagged as vacuous.

### Closure auditing

- [`canary-batwoman`](../../agents/skills/claude-code/batwoman/SKILL.md) —
  Reports whether the files a closed issue's fix changed have actually
  **executed** since that fix merged. GitHub closes an issue on a keyword match,
  which checks neither that the fix works nor that it ever ran. Advisory, and
  the first skill here that required the network (`gh`): deterministic, network,
  no agent.
- [`canary-unquarantine`](../../agents/skills/claude-code/unquarantine/SKILL.md)
  — Bundled executable skill (`scripts/cli.mjs`). The release half of katana's
  quarantine: finds the ticket each ledger row waits on (following hand-offs, so
  a closed issue "filed upstream" waits on the upstream ticket) and classifies
  every row as candidate, blocked, stale, unlinked or abstained, with a printed
  denominator. Read-only; needs the network (`gh`, and Jira when company.json
  configures it). An unreadable tracker abstains, never reads as clear.

### Run-history gap analysis

- [`canary-clocktower`](../../agents/skills/claude-code/clocktower/SKILL.md) —
  Reports which run-history consumers the store on disk actually feeds, per
  required field with denominators, and abstains loudly on a missing or empty
  store. Deterministic, no network, no agent.

### Run replay

- [`canary-rewind`](../../agents/skills/claude-code/rewind/SKILL.md) — Replays
  one failed test from run history at its recorded commit in a scratch worktree,
  and bounds the conclusion by a per-dimension fidelity table (restored /
  not-restored / not-recorded). Hands intermittent results to the flakiness
  tools rather than deciding them. Needs `git`; no network beyond one fetch.

### Test ordering

- [`canary-shiva`](../../agents/skills/claude-code/shiva/SKILL.md) — Predictive
  test ordering. `canary order` ranks test files likeliest-to-fail first from
  run history and the diff, the vitest sequencer applies the plan, and
  `canary order --report` says whether time to first failure actually dropped
  (advisory, `insufficient` until 20 failing runs). Never drops a test.

### Test hygiene & reliability

- [`canary-savant`](../../agents/skills/claude-code/savant/SKILL.md) —
  Order-dependence & isolation detector. A static pass flags shared-state smells
  that predict order-dependent tests; an opt-in confirming pass shuffles the
  suite under a pinned seed and (for pytest) bisects the prefix to name the
  polluter. The first JS/Node skill (`requires: node>=20`).
- [`canary-katana`](../../agents/skills/claude-code/katana/SKILL.md) —
  Quarantines deleted and newly-skipped tests into an append-only provenance
  ledger, alarming in exactly one case: the deletion dropped the last coverage
  of a critical-area symbol. Silent by default; degrades to recording-only when
  critical-area data is absent.
- [`canary-blackhawk`](../../agents/skills/claude-code/blackhawk/SKILL.md) —
  Temporal-dependency linter. Statically flags tests that lean on wall-clock
  time, a real delay, or the local timezone — the ones that pass all day and
  fail at midnight, across a DST boundary, or on Feb 29 — suppressing itself
  when a frozen-clock idiom is already in use.
- [`canary-ivy`](../../agents/skills/claude-code/ivy/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Suite overgrowth report: setup bodies
  repeated across files, tests whose covered lines are identical (each finding
  says shared coverage does not show shared assertions), and test and file
  durations that grew over the run-history store, with the run where each grew.
  Report only (ADR 0039): it never says which test should go and is never a
  gate; no input at all abstains with exit 3.
- [`canary-hawk-dove`](../../agents/skills/claude-code/hawk-dove/SKILL.md) —
  Bundled executable skill (#618, slice). Outcome labels for past gate findings
  (real, noise, intentional, or an escape the gate missed) in an append-only
  ledger with provenance, and a per-gate count report. Derives the ADR 0025
  guardian labels; anything else is one `label` or `escape` command. Abstains
  with exit 3 below 30 adjudicated labels per gate and never proposes a
  threshold.

### Orchestration

- [`canary-test-pipeline`](../../agents/skills/claude-code/test-pipeline/SKILL.md)
  — Multi-phase orchestrator composing `canary-ci-ready`,
  `canary-critical-areas`, `canary-edge-case-discovery`,
  `canary-failure-impact`, and test generation into a sequential pipeline with a
  convergence loop, looping until CI-ready or the user stops. Invoked by
  `/canary-test-pipeline`.
- [`canary-dev-pipeline`](../../agents/skills/claude-code/dev-pipeline/SKILL.md)
  — Bundled executable skill (#666). The dev-time sibling of
  `canary-test-pipeline`: with no arguments it reads the working diff and prints
  an advisory brief within a 5-second budget. The brief covers critical-areas
  risk, which changed source files no test ties to (katana's tie rules), savant
  and blackhawk smells on changed tests, and which agent skill to run next.
  Findings never change the exit code; nothing to analyse exits 3. It is not a
  gate (that is `canary-pr-guardian`) and runs no test.

### Integration & shipping

- [`canary-pr-guardian`](../../agents/skills/claude-code/pr-guardian/SKILL.md) —
  PR / pre-commit test-guardian. Runs a deterministic Tier-0 diff-coverage pass
  and posts fidelity-labeled findings (coverage-verified › graph-verified ›
  heuristic) on a sticky PR comment, with optional at-desk authoring of missing
  tests. Gate defaults to soft. Invoked by `/canary-pr-guardian`.
- [`review-and-merge`](../../agents/skills/claude-code/review-and-merge/SKILL.md)
  — Reviews a finished, locally-green change before the push: parallel
  adversarial review of the diff, canary's own checks and design-craft where
  they fit, resolve confirmed findings with regression tests, then commit, PR,
  and squash-merge while watching CI to green. Bakes in this repo's conventions
  (no co-author trailer, squash, prettier, exclude local IDE churn, roadmap
  update). Not for the implementation itself.

### Maintenance & instrumentation

- [`canary-add-framework`](../../agents/skills/claude-code/add-framework/SKILL.md)
  — Add a new testing framework to Canary's registry end-to-end. Enforces the
  classifier↔registry contract, authors the registry entry, validates the
  execution command, and updates docs + state.
- [`canary-misfit`](../../agents/skills/claude-code/misfit/SKILL.md) — Bundled
  executable skill (`scripts/cli.mjs`). Injects seeded route-layer faults
  (latency, 5xx bursts, aborted responses, named slow-network envelopes) into a
  Playwright run and reports a per-flow verdict — graceful, degraded, or
  shattered. Advisory, never a gate; composes optionally with
  `canary-instrument`.
- [`canary-instrument`](../../agents/skills/claude-code/instrument/SKILL.md) —
  Bundled executable skill (`scripts/cli.mjs`). Instruments a Playwright run
  with OpenTelemetry and emits a `run.json` artifact correlating every test to
  the outbound HTTP requests it made, with zero manual bookkeeping in test code.

### Setup

- [`canary-setup-harness`](../../agents/skills/claude-code/setup-harness/SKILL.md)
  — Configure the Harness Engineering guardrails in a new Canary project or
  fork. Installs the harness CLI, initialises the config, wires up CI workflows,
  and verifies all gates pass.

- [`canary-company-knowledge`](../../agents/skills/claude-code/company-knowledge/SKILL.md)
  — Scaffold `.canary/company.json`, the org-specific pointer file
  `canary-ci-ready` and `canary-failure-impact` assume already exists; prompts
  for the fields that can't be inferred.

### Analysis

- [`canary-fleet-health`](../../agents/skills/claude-code/fleet-health/SKILL.md)
  — Fleet-wide flake/spike/regression health summary across suites from the
  run-history store, condensed to one scannable chat-turn report.

- [`canary-cassandra`](../../agents/skills/claude-code/cassandra/SKILL.md) —
  Vacuous-test detection: tests that pass without proving anything (an assertion
  identical to the value it checks, a target never invoked, an absence observed
  on a bystander). Deterministic and advisory; a zero denominator exits 3 rather
  than reporting a pass.

## SKILL.md Format

Every skill in this tree follows the same structure:

1. **Tagline** — one sentence, what the skill does
2. **When to Use** — bulleted use-cases plus explicit NOT-for clauses
3. **Process** — broken into numbered phases with numbered steps
4. **Canary Integration** — files, env vars, and project entry points the skill
   touches
5. **Success Criteria** — measurable end-state conditions
6. **Rationalizations to Reject** — table of common shortcuts and why they fail
7. **Examples** — concrete walk-throughs (happy path + at least one failure
   path)
8. **Escalation** — when to stop the skill and surface to the user

This shape comes directly from the harness-engineering skill convention. Skills
authored outside this format don't belong here — file them as guides or wiki
pages.

## Usage

### Claude Code

Invoke by referencing the skill name in conversation, or via one of the 13
registered slash commands (`commands/*.md`) that wrap a skill or agent — e.g.
`/canary-write-test`, `/canary-ci-ready`, `/canary-critical-areas`. See
[README.md's Usage section](../../README.md#-usage) for the full
command-to-skill mapping.

```text
Use the canary-generate-test skill to write a load test for /v1/search.
```

### Programmatic

Most skills here are documentation, not executable artifacts — they describe
_how an agent should behave_, not a function to call. Several are bundled
executable skills with their own CLI entry point (`cli:` in frontmatter).
`canary-barda`, `canary-batgirl`, `canary-blackhawk`, `canary-cassandra`,
`canary-cry`, `canary-dev-pipeline`, `canary-fail-fast`, `canary-harley`,
`canary-hawk-dove`, `canary-instrument`, `canary-ivy`, `canary-katana`,
`canary-misfit`, `canary-question`, `canary-savant`, `canary-screech`,
`canary-shadow`, `canary-signal`, `canary-starling`, `canary-strix`,
`canary-sweep`, `canary-test-reporter`, and `canary-unquarantine` all ship a
Node entry (`scripts/cli.mjs`). Run those directly, e.g.:

```bash
node agents/skills/claude-code/fail-fast/scripts/cli.mjs --help
```

Seven skills point `cli:` at a `canary` subcommand instead of a script:
`canary-batwoman`, `canary-clocktower`, `canary-judomaster`, `canary-manhunter`,
`canary-mission-briefing`, `canary-rewind`, and `canary-shiva`.
`canary skills run <name> -- <args>` runs that subcommand with the args, and
`canary skills verify` checks it against the same command list, so a skill
verify accepts is one run can start.

For the rest — generation, review, healing, and analysis — there is no
standalone `generate`/orchestrator command; that pipeline was removed in v3.0
and now runs through the Claude Code plugin (`/canary-write-test` and friends)
using your session's own LLM. The deterministic, no-LLM subset of that work
(`recommend`, `init`, `run`, `review-test`, `flake-check`, `heal-test`,
`migrate`, and more) is exposed on the `canary` CLI — run `canary --help`, or
see [README.md's Usage section](../../README.md#-usage) for the full,
use-case-organized command list.

## Authoring New Skills

Before adding a skill, confirm:

- The workflow is **prescriptive** (a sequence an agent should follow), not
  **descriptive** (an explanation of how something works). Descriptive content
  goes in `docs/guides/`.
- The workflow is **agent-invokable** — there's a clear trigger phrase or
  context that should make an agent reach for it.
- The workflow has **at least one rationalization worth rejecting** — if no
  shortcut is tempting, the skill is probably too thin and should be a guide
  instead.

Then mirror the SKILL.md format above. Use the existing skills in this catalog
as templates — match section ordering, table style, and example density.

## The skill-CLI contract

A skill that declares `cli:` in its frontmatter ships an executable entry point,
and every one of them behaves the same way. That uniformity is enforced, not
merely encouraged: `test/skill-cli-conformance.test.ts` **discovers** every
SKILL.md declaring `cli:` and holds it to the contract below, so a new skill is
covered the moment it lands rather than when someone remembers to add a copy.

| Situation                                        | stdout/stderr                            | Exit                |
| ------------------------------------------------ | ---------------------------------------- | ------------------- |
| `--help` / `-h`                                  | usage on **stdout**                      | 0                   |
| unknown flag, missing/empty value, bad int       | `<prog>: error: <message>` on **stderr** | 2                   |
| runtime failure (missing file, unreadable input) | `<prog>: <message>` on stderr            | 1                   |
| advisory run, findings present                   | report                                   | 0 unless `--strict` |
| zero items verified                              | the abstention line                      | 3 under `--strict`  |

Do not hand-roll the parsing loop. Five skills did, and the same bug class came
back three consecutive rounds — the pattern was copy-paste, so each new skill
inherited whichever version its author copied, and two copies drifted into
passing against buggy code. Instead, declare a spec and export it:

```js
import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
} from '../../../lib/parse-args.mjs';

export const CLI_SPEC = {
  prog: 'canary-example',
  booleans: { '--json': 'json', '--strict': 'strict' },
  values: { '--repo': { key: 'repo' }, '--seed': { key: 'seed', type: 'int' } },
  defaults: { repo: '.' },
  required: [],
  // Declaring positionals also enables `--` and a lone `-`; a CLI that takes
  // no paths gets neither, since there is nothing for them to protect.
  positionals: { key: 'paths', defaults: ['.'] },
};

const parseArgs = createParser(CLI_SPEC);
```

`CLI_SPEC` is the bridge between discovery and per-skill flags: the conformance
suite reads it to generate that skill's cases. A CLI that hand-rolls its parser
again exports no spec and fails the suite.

[`lib/parse-args.mjs`](../../agents/skills/lib/parse-args.mjs) owns four
invariants that are easy to get wrong by hand:

1. **null-prototype lookup** — on a plain object every inherited key resolves
   truthy, so `--toString` was swallowed as a value flag instead of rejected.
2. **empty-value rejection** — `--repo=` is typed by nobody, but
   `--repo "$UNSET_VAR"` expands to `--repo ''` in any shell, and an accepted
   empty path silently retargets writes at the process CWD.
3. **arity checking** — a value flag never consumes the next flag as its value.
4. **`--flag=value`** — both spellings, everywhere, not per-skill.

Deliberate divergences from argparse, shared by the whole family: flags must be
spelled in full (no prefix abbreviation), and `--bogus --help` exits 2 rather
than printing help.

### `cli.mjs` and `main.mjs`

`cli.mjs` is a small starter and `main.mjs` holds the skill's code.
`npx skills add` copies one skill folder without the shared `lib/`, so
`main.mjs` can't load there. The starter notices, has `npx` fetch the published
CLI, and runs that package's own copy (#2194). It doesn't use
`canary skills run`, which would let a `.canary/skills/` folder in the current
repo replace the skill without anyone agreeing to it. If the package can't be
fetched, it exits 3, because nothing was checked.
`test/skill-standalone.test.ts` keeps every starter identical apart from its
name and exports.

### Other shared modules

- [`lib/is-main.mjs`](../../agents/skills/lib/is-main.mjs) — the entry-point
  check for a script that can import `lib/` (`if (isMain(import.meta.url))`). It
  compares resolved real paths, so a CLI reached through a symlink or a
  URL-encoded path still runs instead of printing nothing and exiting 0 (#1182).
- [`lib/jsx-text.mjs`](../../agents/skills/lib/jsx-text.mjs) and
  [`lib/js-literals.mjs`](../../agents/skills/lib/js-literals.mjs) — mask JSX
  children text in `.tsx`/`.jsx` before canary-blackhawk and canary-savant read
  a line, so `<p>It's</p>` cannot open a phantom string (#1188). They mirror the
  engine's `ts/src/core/jsx-text.ts` and `js-literals.ts`;
  `ts/test/jsx-mask-conformance.test.ts` fails if the two copies diverge.
- [`lib/junit-cases.mjs`](../../agents/skills/lib/junit-cases.mjs) — the
  `<testcase>` elements of a JUnit XML report, for canary-unquarantine and
  canary-savant (#2084). `test/fixtures/junit-conformance.json` holds them, the
  engine's history reader and npm's ingest reporter to the same test identities
  and outcomes.

## Related

- [Guides](index.md) — descriptive component documentation
- [Architecture Deep-Dive][arch-deep-dive] — internals for skill authors who
  need to know what they're orchestrating
- [Roadmap](../roadmap.md) — planned skills and capabilities

[arch-deep-dive]: ../../docs/wiki/Architecture-Deep-Dive.md
