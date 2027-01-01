# Repository structure

What each part of the tree does. The short map is in
[AGENTS.md](../../AGENTS.md).

## Entry Points

- **CLI:** [ts/src/cli.ts](../../ts/src/cli.ts) — The primary entry point for
  the agent. Handles command-line arguments and high-level orchestration.
  Commands: `recommend`, `frameworks`, `feedback`, `run`, `init`, `migrate`,
  `setup`, `skills list`, `env-setup` (alias for `setup`), `version`,
  `review-test`, `flake-check`, `heal-test`, `vacuity-check`, `promote-check`,
  `ci-ready`, `inventory`, `gen-data`, `php floor`, `php audit`,
  `evidence export`, `trace-outline`, `check`.

## Core Services (`ts/src/core/`)

- **Orchestrator:** removed in v3.0 — LLM generation pipeline is now handled by
  the `/canary-write-test` slash command in the host session.
- **Classifier:** [ts/src/core/classifier.ts][classifier] — Identifies
  requirement types and selects target frameworks based on tech stack.
- **Scaffolder:** [ts/src/core/scaffolder.ts][scaffolder] — Generates the
  initial test files, boilerplate, and project structure.
- **Executor:** [ts/src/core/executor.ts][executor] — Runs generated tests and
  captures execution output, logs, and errors.
- **Recommender:** [ts/src/core/recommender.ts][recommender] — Suggests
  frameworks, testing strategies, and LLM providers.
- **Framework Registry:** [ts/src/core/framework-registry.ts][fw-registry] —
  Internal registry for managing supported testing frameworks and their
  capabilities.
- **PHP security gates (#1465):**
  [ts/src/core/php-floor.ts](../../ts/src/core/php-floor.ts) judges runtime
  versions against the PHP2Shell patched floor per branch, and
  [ts/src/core/composer-audit.ts](../../ts/src/core/composer-audit.ts) turns
  `composer audit` into a gate whose denominator is the `composer.lock` package
  count. [ts/src/php/php-cli.ts](../../ts/src/php/php-cli.ts) wires both as
  `canary php floor|audit`. A distro build below the floor (`8.3.6-1ubuntu…`) is
  skipped, not judged: distros backport the fix under their own suffix, so the
  upstream number proves nothing. To add an advisory, add a `PhpAdvisory` and a
  test per branch boundary.
- **Trace outline:**
  [ts/src/core/trace/outline.ts](../../ts/src/core/trace/outline.ts) — Renders
  the last DOM in a Playwright `trace.zip` with page text masked, so the test
  healer can fix a selector without reading member data. It fails closed: text
  shows only when it is a literal in a `--known` file, and there is no switch to
  turn masking off. `CANARY_INGEST_REDACT=0` does not affect it.
  [snapshots.ts](../../ts/src/core/trace/snapshots.ts) follows playwright-core's
  internal trace format, which can change between Playwright releases.
- **Metadata Scanner:**
  [ts/src/core/metadata-scanner.ts](../../ts/src/core/metadata-scanner.ts) —
  Reads `package.json`, `tsconfig.json`, `requirements.txt`, and
  `pyproject.toml` to surface exact dependency versions for the generation
  prompt. Enables version-accurate generated imports.
- **Pattern Matcher:**
  [ts/src/core/pattern-matcher.ts](../../ts/src/core/pattern-matcher.ts) — Scans
  existing test files to extract naming conventions, common imports, and
  assertion style so generated tests match the project's existing patterns.
- **Domain Scanner:**
  [ts/src/core/domain-scanner.ts](../../ts/src/core/domain-scanner.ts) — Scans
  project source files (not tests) to extract component names, public functions,
  and API routes for injection into the generation prompt. Prevents the LLM from
  inventing symbol names.
- **Fixture Scanner:**
  [ts/src/core/fixture-scanner.ts](../../ts/src/core/fixture-scanner.ts) — Scans
  test fixture and helper modules to extract named exports, injected as a
  "Project Symbols" section in the prompt so generated tests import real
  identifiers.
- **Code Extractor:** removed in v5.0 — stripped LLM response prose; last caller
  was the orchestrator, which was removed with the keyed CLI surface.
- **Selector Healer:** removed in v3.0 — DOM-aware selector fix logic was part
  of the LLM generation pipeline (orchestrator). Replaced by the
  `/canary-debug-flake` slash command.
- **Quality Scorer:**
  [ts/src/core/quality-scorer.ts](../../ts/src/core/quality-scorer.ts) — Static
  analysis scorer (coverage breadth, assertion density, flakiness risk)
  returning a 0–100 composite score with letter grade. **Vestigial as of v3.0:**
  it was wired into the removed `generate`/orchestrator path and is not
  currently invoked by any live command. Retained pending a decision to re-wire
  it into the plugin flow or remove it.
- **Static Linter:**
  [ts/src/core/static-linter.ts](../../ts/src/core/static-linter.ts) — File:line
  findings without executing tests; powers `canary review-test` and
  `canary flake-check`. `FLAKE-001..004` (flakiness), `LINT-001..003`
  (selectors), `LINT-004` (missing await), `LINT-005` (magic timing values),
  `LINT-006` (no assertions), and `SOUND-001..003` (#605 — a test that pins a
  value no correct implementation must produce: a non-deterministic value used
  as an expectation, exact equality against an inexact fraction, a ratio pinned
  to an integer). Every rule except the selector rules blanks string literals
  **including single-line template literals** before matching — a fixture
  carrying the pattern it tests is data, not a defect, and on this repo that
  distinction was half the linter's output. `LINT-001..003` are exempt by
  design: a selector _is_ a string (`'.btn'`, `'#id'`), so blanking would delete
  those rules outright. Also exports `enumerateTests`, the single "where does
  this test end" implementation shared with the vacuity scanner. The JS half of
  it, including `it.each`/`it.for` tables and `it.skipIf` (#1703), is in
  [ts/src/core/js-declarations.ts](../../ts/src/core/js-declarations.ts). The
  selector rules read only the literal passed straight to a locator call, and
  LINT-006 credits a one-level same-file helper that asserts, through the
  declaration parser in
  [ts/src/core/local-decls.ts](../../ts/src/core/local-decls.ts) that VAC-002
  uses too (#1751).
- **Vacuity Scanner:**
  [ts/src/core/vacuity-scanner.ts](../../ts/src/core/vacuity-scanner.ts) — The
  `canary-cassandra` detection (#612). Finds tests that pass without proving
  anything: `VAC-001` an assertion identical to the value it checks, `VAC-002` a
  target never referenced, `VAC-003` every assertion an absence observed on a
  bystander rather than on the target, `VAC-005` every assertion a trivially
  true presence check on a value the test built itself (#870).
  `VAC-002`/`VAC-003` carry a fidelity ladder (`annotated` via
  `// @covers <symbol>` over `import-inferred`); a test resolvable at neither
  tier becomes a recorded **skip**, never a pass. In a browser-driver (E2E)
  test, detected by
  [ts/src/core/e2e-context.ts](../../ts/src/core/e2e-context.ts), an
  `import-inferred` `VAC-002` is also a named skip (#971). Returns a
  `GateResult` whose `checked` counts **tests**, not files. Surfaced as
  `canary vacuity-check`.
- **PR check:** [ts/src/check/](../../ts/src/check/) runs the test detectors and
  fails only on findings in the files a change touched. Surfaced as
  `canary check`; see [the guide](./check.md).
- **PR verify:** [ts/src/verify/](../../ts/src/verify/) picks the critical
  journeys a change needs and finds their tests. It only lists them so far.
  Surfaced as `canary verify`; see [the guide](./verify.md).
- **Scanner baseline (#1322):**
  [ts/src/core/scan-baseline.ts](../../ts/src/core/scan-baseline.ts) (format,
  identity, comparison) and
  [ts/src/core/scan-baseline-run.ts](../../ts/src/core/scan-baseline-run.ts)
  (flags, exit codes, reports) give `canary vacuity-check` a ratchet mode:
  `--baseline <file>` fails only on findings the file does not hold,
  `--update-baseline <file>` writes it and refuses growth unless
  `--allow-growth` is passed. `canary-savant` and `canary-blackhawk` take the
  same flags through
  [agents/skills/lib/scan-baseline.mjs](../../agents/skills/lib/scan-baseline.mjs)
  and
  [agents/skills/lib/scan-baseline-run.mjs](../../agents/skills/lib/scan-baseline-run.mjs).
  The engine copy is a port, because skills ship without the engine;
  `ts/test/scan-baseline-conformance.test.ts` requires both copies to write the
  same bytes and compare the same way, so change them together. A finding's
  identity is `(file, rule, anchor)` and never its line: the anchor is the test
  name for vacuity-check and the offending source line for the two skills, with
  whitespace collapsed. Identical identities form a multiset, as in the perf
  ratchet (#853). With a baseline flag the baseline owns the exit code: `0` no
  new finding (fixed ones are reported as shrinkage and never fail), `1` a new
  finding or refused growth, `2` a usage error or a missing, malformed or
  wrong-tool baseline file, `3` zero items checked (abstained, and nothing is
  written). `--json` adds a `baseline` block with `checked`, `new`, `fixed` and
  `baselined`.
- **Promotion Verdict:**
  [ts/src/core/promotion-verdict.ts](../../ts/src/core/promotion-verdict.ts) —
  The structured verdict `canary-promote-test` gates on (#477). Composes the
  static linter and the vacuity scanner into six axes, four of which gate
  (`soundness`, `assertions`, `flakiness`, `vacuity`) and two of which report
  (`selectors`, `maintainability`). Absence of a verdict is `abstain`/exit 3,
  never a silently looser or stricter promotion. **No LLM judgement can gate:**
  `VerdictSource` is a single-member union, so there is no field an LLM verdict
  could arrive in and acquire authority — `harness:test-craft` stays an optional
  human audit. Surfaced as `canary promote-check`.
- **Synthetic test data:** [ts/src/core/gen-data/](../../ts/src/core/gen-data/)
  — `canary gen-data --schema <path> --framework vitest` (#765). A JSON Schema
  becomes a `ShapeNode` tree (anything unsupported is an `unresolved` node with
  a reason, never a guess); a mulberry32 generator seeded with a fixed default
  (765) produces boundary, locale-timezone and unexpected-shape cases (cap 50;
  race, partial-network and accessibility are reported `notCovered`); the vitest
  emitter writes literal-only `build<Name>()` and `<name>Cases` under
  `tests/generated/fixtures/`, after running canary-blackhawk and canary-savant
  over its own output. Exit 3 when zero fields resolve or the self-check could
  not run; exit 1 on self-check findings. pytest and the TS compiler-API source
  are later slices.
- **Reporter:** [ts/src/core/reporter.ts](../../ts/src/core/reporter.ts) —
  Exports results to JSON or SARIF (Datadog, SonarQube, GitHub Code Scanning).
  **Vestigial as of v3.0:** it was invoked by the removed `canary generate` path
  and is not currently wired into any live command.
- **Migrator:** [ts/src/core/migrator.ts](../../ts/src/core/migrator.ts) —
  Detects harness-scaffolded test projects (via `harness.config.json` and
  `.harness/`) and migrates them to Canary's layout without touching existing
  test files. Invoked via `canary migrate`.
  `canary migrate --from <overlay> --check` is a no-write **freshness gate**
  (exit 0 in sync / 1 drift / 2 a deployed skill has local edits; `--json` for
  CI). Deployment is one-way: a per-skill content hash in
  `.canary/skills/.deploy-manifest.json` lets `--apply` refresh only unmodified
  deployed copies, never clobbering local edits. A manifest that exists but
  cannot be used is refused with exit 2 and nothing written.
- **Skill Registry:**
  [ts/src/core/skill-registry.ts](../../ts/src/core/skill-registry.ts) —
  Discovers bundled default skills and local project overlay skills (from
  `.canary/skills/`) for slash command resolution via `canary skills list`.
- **CI Environment:** [ts/src/core/ci-env.ts](../../ts/src/core/ci-env.ts) —
  Detects CI environment variables (`CI`, `GITHUB_ACTIONS`, etc.) to enable
  headless optimizations and force JSON output in pipelines.
- **Environment Detection:**
  [ts/src/core/environment-detect.ts](../../ts/src/core/environment-detect.ts) —
  Context-aware persona/environment detection (#341): `BASE_URL` from `.env` +
  `playwright.config.*`, suite-type hints, and an auditable SDET-vs-manual
  user-level heuristic (cwd + open files). Surfaced additively as the
  `environment` block on the MCP `analyze_file` response. Browser-tab detection
  is deferred to the Chrome Extension MCP Bridge (#343).
- **Personas:** [ts/src/core/persona.ts](../../ts/src/core/persona.ts) — the
  audience definition skills **consult** instead of hand-rolling "if tester, use
  simpler words" (#462), and the consumer the detection above never had (#341).
  `ts/src/data/personas/registry.json` names each audience with an explanation
  `depth`, preferred `formats`, and a `reasoning` switch; `resolvePersona` picks
  one from an explicit id, then a detected level clearing **both** registry
  floors, then the fallback — always reporting `source`, `reason`, and the
  detector's `signals`. Surfaced additively as the `persona` block on
  `analyze_file`. **Two floors, because one of them cannot work alone:** the
  detector's confidence is `|sdet - manual| / total`, a _margin_ rather than a
  probability, so a single unopposed observation arrives at `1.0` and a
  confidence floor screens ties and nothing else. `minDetectionSignals` (2)
  requires two **independent** signals, counted by _kind_ — the text before the
  first `": "` — so ten open TypeScript files are one observation restated, not
  ten facts. Below the floor the reason says how many signals were found rather
  than "no signal", because "too little evidence" and "no evidence" have
  different fixes. Relatedly, `analyze_file` re-derives the level **without**
  the file it was asked about: that path is the tool's own argument, not an
  observation of the caller, and counting it let any `.ts` file in any project
  with a `package.json` clear the floor. One consequence worth knowing: `manual`
  is no longer inferable through `analyze_file` (a manual artefact was its only
  unopposed signal there), so it is reached by `CANARY_PERSONA=manual`. The
  fallback is explanatory, so that failure is safe. Three further boundaries are
  decisions, not omissions: **voice is not a persona field** (and voice is
  presentation only: it never alters JSON, exit codes or annotations,
  [ADR 0031](../knowledge/decisions/0031-voice-never-touches-machine-output.md))
  (`voice/discovery.md` already owns that axis, and collapsing the two would
  make "terse in a given voice" inexpressible); the **fallback is explanatory
  rather than terse**, because most users never configure this and
  under-explaining fails a manual tester silently where over-explaining merely
  annoys an SDET; and the module reads **no** environment variable itself, so
  `CANARY_PERSONA` is read at the call site and the resolver stays pure.
  `CANARY_PERSONA` is unrelated to `canary doctor --audience`, which tags which
  overlay _checks_ run and ships no vocabulary of its own. Overlays extend the
  registry through `.canary/personas.json`, arbitrated by the same `precedence`
  contract as skill-name collisions (#333).
- **Feedback:** [ts/src/core/feedback.ts](../../ts/src/core/feedback.ts) —
  Builds a pre-filled GitHub issue for `canary feedback` (#345) with
  non-sensitive context (version/OS/Python/install); never env vars or file
  contents. (New in v5.12; unrelated to the removed-in-v3.0 generate-era
  feedback path.)

## Claude Code Plugin (`.claude-plugin/`)

Canary is also loadable as a Claude Code plugin for in-editor test generation
via slash commands.

- **MCP server:** [ts/src/mcp-server.ts](../../ts/src/mcp-server.ts) — FastMCP
  server exposing six tools to Claude Code: `canary__analyze_file`,
  `canary__write_test_file`, `canary__run_tests`, `canary__init_suite`,
  `canary__list_frameworks`, `canary__migrate`.
- **Manifest:** [.claude-plugin/plugin.json](../../.claude-plugin/plugin.json).
  Its `version` (and the `canary` entry's `version` in
  [.claude-plugin/marketplace.json](../../.claude-plugin/marketplace.json)) must
  match `npm/package.json`. A `chore(release)` bump must touch **all three**,
  plus the README version badge; `scripts/bump-version.mjs <version>` stamps
  every one of them, and `ts/test/version-consistency.test.ts` fails CI if they
  drift. (There is no `pyproject.toml` — the Python engine was retired in the
  v6.0.0 cutover, and the guard is a vitest suite, not pytest.)
- **Agents:** `agents/*.md` — eight agent definitions: `canary-test-generator`,
  `canary-test-author`, `canary-test-reviewer`, `canary-test-healer`,
  `canary-initializer`, `canary-migrator`, `canary-framework-advisor`,
  `canary-flake-hunter`. They are **declared** in `plugin.json` `agents`, which
  replaces Claude Code's recursive `agents/` scan; without it every nested
  `SKILL.md`, command and mirror registered as a fake agent type (#1204). A new
  agent must be added to that list; `ts/test/plugin-agents.test.ts` fails if the
  list and the top-level files differ.
- **Skills:** `agents/skills/claude-code/<name>/SKILL.md`. Claude Code's default
  skill scan reads only a top-level `skills/`, so `plugin.json` **declares**
  `skills` as one path per adopter-facing skill folder (this key adds to the
  default scan; `agents` replaces it). Without it a plugin-only install got no
  canary skills (#1210). Repo-internal skills (`review-and-merge`,
  `canary-setup-harness`, `canary-add-framework`) are deliberately left out so
  they never reach plugin users; never register the parent directory. A new
  skill must be added to `skills` or to `INTERNAL_SKILLS` in
  `ts/test/plugin-skills.test.ts`, which fails on an unclassified skill, an
  internal one registered, a registered one that would not load (missing
  `SKILL.md`, `name` ≠ directory, no `description`), or descriptions that stop
  naming the real agent count, the skills and the MCP server. Skills list as
  `canary:<name>`; on a machine that also has the harness plugin, its generated
  `harness:canary-*` commands list too (suppress either via `skillOverrides`).
  - `canary-starling` (#1151): the QA site feed composer. Reads the run-history
    store, `canary.run/1` run files, the katana ledger and a
    `canary ci-ready --json` report, and writes one `canary.site/1` `site.json`,
    validated before it is written (an invalid feed is never written). Absent
    inputs become `not-assessed` assessments; zero runs abstains.
  - `agents/skills/lib/hardening/` (#1906, ADR 0051): the one place skill output
    is made safe. `plain` (terminal, logs, JSON for people), `md` (Markdown),
    `visible` (operator diagnostics), the `within` containment predicate with
    `symlinkOnPath`, `physicalWithin` (a path walked the way the OS walks it,
    naming the first link inside a root), `writeFileNoFollow` (an `O_NOFOLLOW`
    write for any file a hostile tree could plant as a link; the plugin's
    PreCompact hook imports it too), and content-free parse/read error reasons.
    Import it; never copy an escaper.
    `agents/skills/test/fixtures/hardening-corpus.json` holds every class it
    must neutralise, and `ts/test` runs the same corpus against the `ts/src`
    helpers. Its `ts/src` twin is `ts/src/core/hardening/` (#1966): the same
    `plain`/`md`/`visible`, byte-for-byte by the corpus, so change both
    together. `canary` human output wraps each repository value in `text`,
    `block` or `runnerOutput` (`human.ts`) where it is interpolated, never the
    whole stream; `ts/test/raw-output-sinks.test.ts` fails on a new raw
    `deps.out`/`deps.err` interpolation and on a stale allowlist count. None of
    them can print a CI runner command (#2079). A skill CLI prints through
    `agents/skills/lib/ci-log.mjs` (`logText`, `logNote`, `logJson`, #2129) for
    the same reason; `agents/skills/test/skills-ci-commands.test.ts` fails on a
    `console.*` or `process.std*.write` that does not. MCP tool results go
    through `mcpResult` (`mcp.ts`, the ADR 0051 addendum, #2044) at
    `toToolResult`, once for every tool: hidden characters shown as code points,
    the tool's own prose through `plain`, and no Markdown escaping, since the
    agent writes the values back into code.
  - `agents/skills/lib/site-kit/` (#1151): the QA site kit. Framework-free
    custom elements (verdict, needs attention, suites, feature matrix, tag
    groups, flaky and skipped, pillars, reporting) loaded by `canary-site.js`
    from a page's `<meta name="canary-feed">`. Abstentions are text in a live
    region; styling reads only `tokens.css`; no composite score (ADR 0036).
    Shared rules live beside the panels: `verdict.js` answers whether the tests
    passed, `suites.js` decides whether a suite's latest run counts,
    `attention.js` what needs a person, `standard.js` what a project reports,
    `run-words.js`, `suite-facts.js`, `measures.js` and `unreliable.js` what the
    panels say (no DOM; a panel only draws it), `lists.js` the ten-row limit.
    Use them; do not re-decide. The kit and `lib/contracts/` are typed in JSDoc
    under `strict` (#1593). Give a `new Map()` or an empty list its type, or
    what is read from it is `any`. A new contract field goes in the schema and
    in `lib/contracts/records.d.mts`; a test holds the two equal. Shared types
    live in `lib/*.types.d.mts`, outside the kit `canary-barda` copies.
  - `agents/skills/lib/site-kit/case-review/` (#1884, ADR 0054): the rules for
    reviewing manual test cases, published as `canary-test-cli/case-review`.
    Advice only, ES builtins only. Judge any new way to find duplicates on
    `test/fixtures/case-review-pairs.json`; its held-out half is for one final
    measurement, not for tuning.
  - `agents/skills/lib/contracts/shapes/` (#1151, ADR 0053): made-up projects,
    one per way a project can look, published as
    `canary-test-cli/project-shapes`. `test/site-kit-shapes.test.ts` runs every
    registered panel against every shape; add a shape rather than a special
    case.
  - `canary-barda` (#1151): builds a self-contained static QA site from a
    validated `canary.site/1` feed (index.html + site.json + kit/), or with
    `--sites` a picker and one site per feed. `scripts/demo-feed.mjs` writes the
    demo feed. The product site in `site/` goes at the root of the same deploy.
    Guide: `docs/wiki/QA-Site.md`. An invalid feed builds nothing; a non-empty
    out dir is refused; zero runs reports ABSTAINED.
  - `canary-katana --check` (#1319): the ledger-coverage gate. It walks the test
    files (`scripts/skipscan.mjs`, using diffscan's own skip patterns) and exits
    1 when a static skip has no ledger row for its `(file, test)`.
    Runtime-conditional skips (`skipIf`, Playwright `test.skip(cond)`, pytest
    `skipif(cond)`) are exempt and counted, but a literal condition is static. A
    committed `.only`/`fit`/`fdescribe` exits 1 as `focused`
    (`scripts/jsskips.mjs`). Zero files read, a PATH matching no test file, or
    an unreadable ledger exits 3. `--record` appends the missing rows, taking
    provenance from `git blame`.
  - `canary-unquarantine` (#1455): the release half of katana's quarantine
    ledger. `audit` resolves each row's blocker (v2 `issue`, else the comment
    above the marker, the reason, the title), follows hand-offs from closed
    GitHub issues to the upstream ticket — closed-to-upstream is not fixed — and
    classifies candidate / blocked / stale / unlinked / abstain. Needs the
    network (`gh`; Jira only for company.json `jira_projects`). Zero rows read
    or any unreadable tracker abstains, never reads as clear.
  - `canary-cry` (#608): the pre-launch "try to break it" sweep of ordinary user
    flows, judged by state corruption. `validate` / `matrix` / `report` are
    Tier-0 (`report` ranks a run's `findings.json` into `report.md`, a replay
    command per verdict); `run --live` is the first skill that writes to an
    external system, behind the confirmed-manifest gate of
    [ADR 0046](../knowledge/decisions/0046-live-target-skills-confirmed-manifest-no-replay-no-finding.md):
    non-prod only, exit 4 on refusal, and only a human-supplied
    `--confirm <sha>` loads the executor. The SKILL.md agent layer drafts
    `flows.json`, pauses for the human at the gate and triages findings with
    Playwright MCP, and never produces a verdict. See
    [the spec](../changes/canary-cry/proposal.md).
  - `canary-harley` (#616): property tests from confirmed invariants. `propose`
    reads the function signatures in one TypeScript or Python file (the function
    list is the engine's `extractFileFunctions`, the extractor behind
    `analyze_file`) and prints a ranked, heuristic list of candidate invariants.
    `emit --confirm <id>` writes one seeded fast-check or Hypothesis test per
    confirmed id under `tests/generated/property/`, and nothing without
    `--confirm` (exit 2). An id hashes the signature, so a changed type
    invalidates the confirmation. A type with no generator is named, never
    guessed; no engine, no functions or no candidates exits 3. The agent
    presents the list and stops: only a human supplies `--confirm`. See
    [the guide](property-test-generation.md).
- **Slash commands:** `commands/*.md`, loaded by the default `commands/` scan.
- **Activate:** load the repo root as a Claude Code plugin.

## LLM Layer (removed in v3.0)

Removed in v3.0. The provider matrix (`anthropic`, `openai`, `gemini`, `codex`,
`mock`), factory, and client are deleted. LLM generation now runs through the
host Claude Code session via `/canary-write-test` — no API key required.

## Configuration & Data

- **Framework Metadata:** [ts/src/data/frameworks/registry.json][fw-json] —
  Static definitions for framework capabilities and templates.
- **Harness Config:** [harness.config.json](../../harness.config.json) — Defines
  architectural layers, dependency constraints, and project metadata. The layers
  describe `ts/src` by role, plus two for the skills tree: `skills`
  (`agents/skills/claude-code/**`) may import `skills-lib`
  (`agents/skills/lib/**`), never the reverse (#1155), and two for the runtime
  CLI: `npm-cli` (`npm/src/**`) may import the published reporter `npm-reporter`
  (`npm/src/reporters/**`, declared first because binding is first-match), never
  the reverse (#1443). Because binding is first-match by filename and `cli`
  (`ts/src/**/*cli*.ts`) is the first layer, every domain file whose name
  contains `cli` — `ts/src/history/retention/cli.ts`,
  `ts/src/briefing/briefing-cli.ts`, even `ts/src/history/cli-deps.ts` — binds
  to `cli` and gets the `cli` allowlist, not its domain's. That is intended: a
  domain's command wiring may reach across layers the way the top-level CLI
  does. It also means an edge from a domain's `*cli*.ts` file proves nothing
  about the domain layer, so domain edges are declared on the domain (#1752):
  `critical-areas` allows `guardian` because it reuses guardian's coverage
  report reader (`guardian/diff-coverage/report-tier.ts` and its types) rather
  than a copy in `core`. `critical-areas-cli.ts`'s `import type` of
  `../main-deps.js` (`composition`) stays a `cli`-binding edge, and the domain
  layer does not get `composition`. `coverage-map` (`ts/src/coverage-map/**`,
  wildcat) allows `core`, `util` and `history`: its result readers reuse
  history's report readers, path keys and the local NDJSON store rather than
  copies. It never imports `history/store.ts`, which reaches the remote store;
  the Tier-0 closure test (`ts/test/coverage-map-tier0.test.ts`) fails if it
  does. Its `cli.ts` binds to `cli`, which allows `coverage-map`. `audit`
  (`ts/src/audit/**`) has the same three, for the same report readers. `check`
  (`ts/src/check/**`) has `core` and `util`: its scanners live in `core`. No two
  layers may allow each other (`harness-config-denominator.test.ts`): `adoption`
  no longer allows `cli`. `briefing <-> cli` is the one named exception, because
  `briefing/comment.ts` and `briefing/deliver.ts` really do import helpers from
  `guardian/cli.ts` and `cli-common.ts` (#1760). Every pattern is required to
  match at least one git-tracked file and every tracked source file under each
  source root (`ts/src`, `agents/skills/lib`, `npm/src`) to belong to a layer
  (`ts/test/harness-config-denominator.test.ts`, which prints the per-root
  module count), because a rule that matches nothing still reports as configured
  (#543), and a root no layer matches is never parsed by `harness check-deps` at
  all (#1155).
- **QA data contract:** `agents/skills/lib/contracts/` — `canary.run/1`,
  `canary.assessment/1` and `canary.site/1` as JSON Schemas plus a
  zero-dependency validator, `validate.mjs <file> [--layer L] [--json]` (exit 0
  valid, 1 refused, 2 usage; its API lives in `document.mjs`). A producer
  imports `field-checks.mjs` for the validator's own timestamp, calendar-date
  and repo-relative checks rather than a weaker copy (#1225). The ingest
  reporter writes a `canary.run/1` file when `runFile` is set; its optional
  `level`, `features` and `description` come from the suite, and absent means
  "not reported" ([ADR 0052][adr-0052]). `canary ci-ready --json` checks carry
  `measure` for assessments. Specs in `docs/specs/canary-*-contract.md`; [ADR
  0035][adr-0035]. `canary.tool-review/1` (`canary-blackalice`'s report) is a
  standalone contract outside the layer family: its schema sits in the same
  directory, and it is validated by its own API-only entry point,
  `tool-review.mjs` (`validateToolReview`, five named rules), never by
  `validate.mjs`, which refuses it with a pointer there ([ADR 0045][adr-0045]).

## Generated Artifacts

- **Playwright Tests:** `tests/generated/` — Automated tests generated by the
  agent. These are considered output artifacts and are generally excluded from
  manual review.

## TypeScript engine (`ts/`)

**Migration complete.** `ts/` **is** the engine. The strangler port finished in
the v6 cutover: the Python engine was deleted, and v6.1.0 removed the last
Python from the plugin hooks and maintenance scripts. There is no longer a
"pilot", a shipping Python product, or a cross-language boundary to preserve.

- **Scope:** all of `ts/src/` — `core/` (classify, recommend, scan, adopt),
  `guardian/`, `analysis/`, `history/`, `cli.ts`, `mcp-server.ts`.
- **Toolchain:** TypeScript (strict) + Vitest (v8 coverage gate, lines 90 /
  branches 85) + Prettier. No ESLint (the repo uses none; the `protect-config`
  hook blocks AI-authored linter configs). CI job id `ts-validate` in
  `harness-quality.yml` (displayed as **TS engine (pilot)** — the label is a
  leftover from the migration, not a statement of status).
- **Run history:** `test-results/reports/history-v2.jsonl` (NDJSON, one
  run-record per line) remains the on-disk contract between the executor, the
  history store, and `analysis/`. **`canary history record` is the writer**
  (#538; reads vitest JSON, Playwright JSON since #956 and JUnit XML since #963,
  all with `duration_ms`) — before it existed nothing in the product wrote the
  file, so the whole `analyze` / `history` surface had only ever been read
  against synthetic fixtures. `record` stores `test_file` relative to the git
  top-level with `/` separators (the form `git diff --name-only` prints), keeps
  and counts any path it cannot make so (`unjoinableTestFiles: n of m` in the
  success line and `--json`), and records `HEAD` rather than
  `commit_sha: 'local'` inside a repo where HEAD resolves (#1021,
  [ADR 0029](../knowledge/decisions/0029-repo-relative-test-file-history-join-key.md)).
  Since #461 (schema v3,
  [ADR 0030](../knowledge/decisions/0030-history-schema-v3-replay-context.md))
  each run also carries a `replay` block (seed from `--seed` only, runner, Node,
  OS, arch, CI, and where the commit came from) and each test a file
  `start_index` where the report has start times; the reader accepts v2 and v3.
  Rows written before that keep their old values. Canary's own store persists
  between CI runs: the `fleet-health` job in `dogfood.yml` restores it from the
  Actions cache before `record` (it runs on push to `main` only), saves it
  after, and annotates a warning while the store holds fewer runs than the
  flake-verdict minimum. **Retention (#1024):** `record` stays append-only and
  unbounded on write, so nothing a consumer records is dropped behind their
  back; retention is a separate, explicit verb, `canary history trim --keep <n>`
  (local NDJSON stores only — it refuses rather than no-ops when a db-url is
  configured). A run with no readable timestamp is always kept, with a warning.
  `fleet-health` runs it with `--keep 50` between `record` and the cache save,
  because cache entries are immutable and each run saves a fresh one holding the
  whole store (~0.125 MB gzipped per recorded run), so an unbounded store meant
  an unbounded entry. 50 sits above both read-side windows — the flake minimum
  of 10 and the 30-run analyze window — so a trim can never starve a reader into
  an abstention; `ts/test/workflow-false-green.test.ts` and
  `ts/test/history-trim-windows.test.ts` hold that ordering. New history
  consumers take the async `AsyncHistoryStore` from `makeStore()`, never
  `NdjsonHistoryStore` directly; see
  [ADR 0013](../knowledge/decisions/0013-history-store-async-interface.md).
  `canary rewind <run_id> --test <name>` replays one failed test from the store
  at its recorded commit in a scratch worktree and reports per dimension what
  was restored (#461, [guide](rewind.md)); it exits 0 or 3, never 1.
  `canary order --suite <s> [files...]` reads the same store plus the diff to
  rank test files likeliest-to-fail first, always a permutation of its input
  (#460, [guide](order.md)).
- **Subprocess contract tests:** spawn through `runCapture()` in
  `ts/test/subprocess-testkit.ts`, never a hand-rolled `execFileSync` try/catch.
  `execFileSync` throws on a non-zero exit — which is the case under test for a
  CLI suite — so each call site used to re-derive the same cast-and-default
  block, and three of them independently tripped the `ts/test` cyclomatic
  threshold of 10 doing it (#622). `runCapture` wraps `spawnSync`, which returns
  the failure instead of throwing.
  `ts/test/subprocess-normalisation-guard.test.ts` fails the build on a fourth
  hand-rolled copy. Note the threshold split (`ts/test` 10, `ts/src` 15) is a
  harness CLI default, not a key in `harness.config.json` — there is nothing
  local to retune.
- **Golden fixtures:** `ts/test/parity.test.ts` compares `AnalysisEngine` output
  against frozen captures in `ts/test/fixtures/golden/`. These began as
  TS↔Python parity captures; with Python gone they are now **regression**
  snapshots. Note the capture script they cite
  (`scripts/capture_analysis_golden.py`) no longer exists, so there is currently
  **no supported way to regenerate them** — treat a mismatch as a TS regression
  to fix, not a fixture to refresh, unless you first restore a capture path. The
  same holds for `ts/test/core-parity.test.ts` and
  `ts/test/fixtures/core-golden/`, with one recorded exception (#1743): the
  `time_sleep`, `wait_for_timeout` and `multi_fix` cases in
  `pattern-healer.json` were rebaselined by hand in #1736, because the Python
  output pinned the bug in #1310. Do not revert them to the Python output.
- **Historical plan:**
  [docs/plans/2026-07-22-ts-migration-pilot-analysis-plan.md](../plans/2026-07-22-ts-migration-pilot-analysis-plan.md)
  (describes the migration as it was planned; kept as a record).

## GitHub Actions (`.github/workflows/`)

The composite action (`action.yml`) is a **tombstone**. The working action was
deleted in v3.0 (7cbe32f8), because it called `canary generate`, which v3.0
removed. v5.0.0 (4c0152e3) put `action.yml` back as a hard-error shim, so a
consumer still pinned to the action gets an `::error::` with the migration path
instead of a missing-file failure. Its message says "removed in v5.0.0" because
that is when the shim shipped; the action has done nothing useful since v3.0. Do
not add steps to it. Use the Claude Code plugin (`/canary-write-test`) instead;
generation runs in the developer's own authenticated session with no API key
required.

**Workflow commands (`::error`, `::warning`, `::group`, …) are never built by
hand (#1958).** A newline followed by `::` in any repository text they carry
starts a new command, so a file name can forge an annotation. In `scripts/`,
call `annotation(cmd, props, message)` from `scripts/lib/workflow-command.mjs`,
and pass log text through its `plain`. In a workflow `run:` block, call the same
file as a CLI (`node scripts/lib/workflow-command.mjs error file=$f -- msg`). A
job that must not run repo code escapes in shell, as
`refresh-arch-baseline.yml`'s `wc_data` and `code_span` do. The guard test
`ts/test/workflow-command-guard.test.ts` fails on a raw sink. A workflow
variable may appear raw in a `::cmd` line only if it is listed there with the
reason it cannot carry author text.

## Mutation testing (advisory, #486)

`canary guardian mutation` reports which mutated lines a test covers but would
not fail on. A mutant nothing notices is a _surviving mutant_, and it is
concrete evidence of a weak assertion, which is what coverage cannot see.

Without `--report` it runs Stryker itself, on the lines the PR adds under
`ts/src` (the guardian's own diff resolution: `--diff`, else the PR diff in CI,
else `git diff`). `--report <path>` instead maps an existing Stryker run, and is
not narrowed to the diff.

- **The run.** Pinned `@stryker-mutator/{core,vitest-runner,instrumenter}`
  10.1.1, `coverageAnalysis: perTest`, the vitest `forks` pool (so no suite is
  excluded), `inPlace` (Stryker's sandbox copies only `ts/`, which breaks suites
  that read repo-root files), and `StringLiteral`/`ObjectLiteral` excluded (spec
  D8). Every target file is snapshotted first and restored byte for byte if a
  killed run leaves it mutated.
- **The cap.** At most 150 runnable mutants per PR (D7), counted up front with
  Stryker's own instrumenter and cut as a deterministic (path, line) prefix of
  whole lines; a capped report says `sampled N of M`. Stryker gets 7 of the
  job's 10 minutes (`--timeout-ms`).
- **The comment.** `--post-comment` upserts its own sticky
  (`<!-- canary-guardian-mutation -->`), separate from pr-check's, kept under
  the comment size budget. CI runs the PR's tests in a step with no token and
  posts from `mutation-report.json` in a separate step (`--post-report`).

- **Advisory, on purpose.** The `mutation` job in `guardian.yml` never fails a
  PR on survivors, and it is listed under `advisory` in
  `.github/required-checks.json`, never under the required contexts. It is
  promoted to a gate only when the exit criterion in the spec (D5) is met on
  measured evidence.
- **Exit codes** follow ADR 0009: `0` every sampled mutant was killed, `1`
  survivors, `3` abstained.
- **Abstention is not a pass.** Zero mutants, no mutant that ran a test (every
  one untested), no mutant covered by any test, an unreadable report, a diff
  with nothing to mutate under `ts/src`, Stryker crashing or timing out, or a
  runner that cannot kill reports `abstained` with the reason, and still writes
  `--report-out`. It never renders "0 survived".
- **A timeout is not a kill.** Timeouts are excluded from the killed numerator,
  so a run that killed nothing and only timed out abstains rather than reporting
  `all-killed`; every non-abstained report renders its timeout count, zero
  included.
- **Untested mutants are counted apart (ADR 0037).** A mutant Stryker reports as
  `Ignored`, `CompileError`, `RuntimeError` or `Pending` never ran a test. It is
  outside `sampled` and every tested tally, and counted in `untested`, which is
  on every `mutation-report.json`, zero included. `sampled + untested` is the
  report's mutant total. Every non-abstained report renders the count, zero
  included, and an abstention renders it whenever it is not zero.
- **A survivor with no `coveredBy` stays a survivor (ADR 0037).** Stryker writes
  the field only under `coverageAnalysis: perTest`, so its absence means
  attribution was not recorded. The survivor counts in `survived` and drives
  exit 1, its line says so, and one line under the headline counts such
  survivors and points at `perTest`. Only Stryker's `NoCoverage` status, or a
  `Survived` mutant with an explicit `coveredBy: []`, is `no-coverage`.
- **Author obligation.** For each survivor, either strengthen a test until it
  kills the mutant, or record why not on the line:
  `// canary:allow-mutant <reason>`. A bare marker with no reason is ignored,
  exactly like `canary:allow-untested`.
- **The runner guard stays.** `@stryker-mutator/vitest-runner` 10.0.0 runs zero
  tests per mutant on vitest 5, so every covered mutant would read "survived"
  (upstream `stryker-js#6210`, fixed in 10.1.x). Any install at or below 10.0.0
  still abstains rather than print that. A `--report` from a `threads`-pool run
  can pass `--pool threads` to disclose the `process.chdir` suites such a run
  had to exclude. Details are in
  `docs/changes/486-diff-scoped-mutation-testing/`.

## canary check files

What each file behind [`canary check`](./check.md) does:

| File                                                                        | What it does                                    |
| --------------------------------------------------------------------------- | ----------------------------------------------- |
| [`cli.ts`](../../ts/src/check/cli.ts)                                       | The command and its options                     |
| [`run.ts`](../../ts/src/check/run.ts)                                       | Runs the checks, decides what is new            |
| [`changes.ts`](../../ts/src/check/changes.ts)                               | What the change touched, from git               |
| [`at-base.ts`](../../ts/src/check/at-base.ts)                               | Which findings the base already had             |
| [`baselines.ts`](../../ts/src/check/baselines.ts)                           | Opens the `--baseline` files                    |
| [`vacuity.ts`](../../ts/src/check/vacuity.ts)                               | Calls the scanner behind `vacuity-check`        |
| [`isolation.ts`](../../ts/src/check/isolation.ts)                           | What each `canary-savant` rule tells the reader |
| [`time-dep.ts`](../../ts/src/check/time-dep.ts)                             | The same for `canary-blackhawk`                 |
| [`removed-tests/detector.ts`](../../ts/src/check/removed-tests/detector.ts) | Finds skipped and deleted tests with no record  |
| [`removed-tests/katana.ts`](../../ts/src/check/removed-tests/katana.ts)     | Runs `canary-katana` and reads its JSON         |
| [`script-detector.ts`](../../ts/src/check/script-detector.ts)               | Turns a skill script's JSON into findings       |
| [`shipped-script.ts`](../../ts/src/check/shipped-script.ts)                 | Starts a skill script that ships with canary    |
| [`render.ts`](../../ts/src/check/render.ts)                                 | Prints the report, and builds the JSON          |
| [`types.ts`](../../ts/src/check/types.ts)                                   | Shared shapes                                   |

[classifier]: ../../ts/src/core/classifier.ts
[scaffolder]: ../../ts/src/core/scaffolder.ts
[executor]: ../../ts/src/core/executor.ts
[recommender]: ../../ts/src/core/recommender.ts
[fw-registry]: ../../ts/src/core/framework-registry.ts
[fw-json]: ../../ts/src/data/frameworks/registry.json
[adr-0035]: ../knowledge/decisions/0035-versioned-two-layer-qa-data-contract.md
[adr-0045]: ../knowledge/decisions/0045-tool-review-ledger-first-contract.md
[adr-0052]: ../knowledge/decisions/0052-the-suite-says-what-it-covers.md
