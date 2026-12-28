# Canary Knowledge Map

## Project Overview

**Canary** is an AI-powered test automation agent that transforms natural
language requirements into high-quality, framework-aware test code. It follows
strict harness engineering practices for layer isolation and architectural
integrity.

## Documentation

- **Wiki Home:** [Home][wiki-home]
- **Architecture Deep Dive:** [Architecture Deep Dive][arch-deep-dive]
- **Harness Integration:** [Harness Integration][harness-int]
- **Harness + Canary Routing & Ownership:**
  [Integration Guide](docs/guides/harness-canary-integration.md)
- **LLM Configuration:** [LLM Providers][llm-config]
- **Self-Healing Loop:** [Self-Healing Loop][self-healing]
- **Main README:** [README.md](README.md)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) — thin pointer to this
  file, plus the one thing a contributor cannot discover from it: fork PRs
  currently cannot pass a required check (#843)
- **Roadmap:** [docs/roadmap.md](docs/roadmap.md)
- **State:** [CANARY_STATE.md](docs/CANARY_STATE.md)
- **Engineering Learnings:** [CANARY_LEARNINGS.md](docs/CANARY_LEARNINGS.md)

### Diagrams

Architecture and flow diagrams live as **Mermaid fenced blocks inside the wiki
page they document** (`docs/wiki/**`) — never as checked-in images. The GitHub
Wiki renders Mermaid natively, so the source stays diff-reviewable, versioned
with the code it describes, and editable without a drawing tool.

Rules:

- **Put the diagram next to the prose it illustrates.** A diagram in a separate
  file drifts from the text within one release.
- **Update the diagram in the same PR as the behaviour it shows.** A stale
  diagram is worse than none: it is trusted more and checked less.
- **Diagram what exists, not what is planned.** If a component is aspirational,
  say so in prose instead of drawing it.
- **CI renders every chart** (`Docs Lint` → `Wiki diagrams render`). The Wiki
  renders Mermaid natively, which means a malformed chart ships _silently_ — the
  job turns that into a PR-time failure. Preview locally with:

  ```bash
  npx --yes @mermaid-js/mermaid-cli@11.17.1 -i docs/wiki/<Page>.md -o /tmp/out.md
  ```

Beware the failure mode this repo has already hit: a doc sweep once refreshed
file _paths_ to the current tree without checking whether the components they
named still existed, leaving a page that looked maintained while describing a
long-deleted architecture. When editing, verify described **behaviour** against
the code, not just the paths.

## Repository Structure

### Conventions

- **Localized Ignores:** `.gitignore` files should be located in the specific
  project/folder they apply to (e.g., `.harness/.gitignore`, `tests/.gitignore`)
  rather than being consolidated into the root `.gitignore`.
- **Deleting a surface = a doc contract.** When you remove a CLI command,
  module, or env var, grep the _entire_ tree (not just `agent/`) for its name
  and update docs/examples in the **same** change. The v3.0 cut removed the
  provider layer, orchestrator, and keyed generate command but left months of
  stale references behind (this drift was the motivation for the guard).
  `scripts/check_removed_symbols.mjs` (run in CI via `leak-gate.yml`) now fails
  the build on that drift — add a row there for each newly-removed surface.
- **Open-core boundary.** This repo is public/open-source. The generic engine
  lives here; **company-specific content** (client names, internal domains,
  proprietary skills, populated `company.json`) lives **only** in a private
  overlay, discovered at runtime via `.canary/skills/`. The same guard enforces
  this: it scans tracked files for internal-hostname patterns plus a
  company-name **denylist** loaded from a gitignored `.proprietary-denylist`
  file (and the `CANARY_PROPRIETARY_DENYLIST` CI secret). The public script
  names no company — keep it that way. Use a neutral placeholder (e.g. `ACME`)
  in public examples.
- **Obfuscate consumer repos too, not just the company.** A consuming repo's
  name, its issue numbers and its suite names identify the company as surely as
  the company name does, and they are easy to miss because they read like
  ordinary provenance ("the worked example is `<repo>#1853`"). 39 such
  references accumulated here while the company name itself stayed clean,
  because the denylist held one and not the other. When a real consumer failure
  is worth citing, cite the **canary-side issue** that records it and describe
  the consumer generically ("a consumer repo", "one consumer's sharded suite").
  Fixture values take a neutral placeholder. The private tracker id belongs in
  the private overlay, not in a comment here.
- **That guard's denominator is the point.** Both halves scan `.md`, `.py`, the
  TS/JS family (`.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`) and the data family
  (`.json`, `.yml`, `.yaml`); the proprietary half adds `.svg`, `.html`, `.txt`
  and `.toml`. Until #578 neither set covered TypeScript, so the gate reported a
  confident green while structurally unable to read the language the repo is
  written in. If you narrow either set, `ts/test/leak-gate-denominator.test.ts`
  fails — it plants a known offender per suffix rather than trusting the
  verdict. Point the gate at a fixture tree with `CANARY_LEAK_SCAN_ROOT`; such a
  run prints a banner saying it does **not** gate the repository.
- **That guard's trigger depends on a repo setting.** `leak-gate.yml` runs on
  `pull_request_target`, which GitHub blocks in public repos by default since
  2026-12-02. Repo Actions policy 25882 (Settings > Actions > Policies) allows
  it for that one file (#1840, ADR 0023 addendum). If its PR runs end in
  `startup_failure` with zero jobs, every PR blocks on the missing required
  context. Check that policy first. Never `--admin` past the gap. The merge
  queue (ADR 0011 addendum) adds `merge_group` to that file, so the policy has
  to allow `merge_group` too, or every queue entry times out on the missing
  context.

#### Branch Naming

All branches must follow this pattern: `<prefix>/<kebab-case-slug>`

##### Allowed prefixes

| Prefix      | Use                                        |
| ----------- | ------------------------------------------ |
| `feat/`     | New feature or capability                  |
| `fix/`      | Bug fix                                    |
| `chore/`    | Maintenance, dependencies, tooling         |
| `docs/`     | Documentation only                         |
| `refactor/` | Code restructuring without behavior change |
| `test/`     | Test additions or corrections              |
| `perf/`     | Performance improvements                   |

##### Slug rules

- Separator between prefix and slug: `/` (not `-`)
- Slug format: kebab-case only — lowercase letters, digits, hyphens
- Max slug length: 60 characters
- Ticket/issue IDs are optional but recommended when one exists:
  `feat/42-short-description`

##### Examples

```text
feat/playwright-mcp-integration
fix/23-classifier-timeout
chore/bump-anthropic-sdk
docs/branching-convention
```

##### Special cases (exempt from prefix rule)

- `main` — protected, never pushed to directly
- `release/*` — release branches created by automation
- `dependabot/**` — auto-generated by Dependabot
- `harness/*` — auto-generated by harness agents

##### Branch cleanup (ADR 0022)

`harness-repo-hygiene` is the branch cleanup path; stop hand-pruning with
`git branch -d` in a loop. Its deletion set is verified by
`node scripts/branch-prune.mjs` (dry-run by default), which classifies with
`git cherry` plus `git ls-remote`, never `git status`, and never offers a
candidate that is on the permanent protect-list (`main`, `release/*`,
`fix/mcp-tool-path-containment`, `fix/migrator-workflow-symlink-escape`) or
checked out in any worktree. `--apply-local` deletes local candidates only;
remote deletion is a human act. Worktree pruning waits for #889.

### Entry Points

- **CLI:** [ts/src/cli.ts](ts/src/cli.ts) — The primary entry point for the
  agent. Handles command-line arguments and high-level orchestration. Commands:
  `recommend`, `frameworks`, `feedback`, `run`, `init`, `migrate`, `setup`,
  `skills list`, `env-setup` (alias for `setup`), `version`, `review-test`,
  `flake-check`, `heal-test`, `vacuity-check`, `promote-check`, `ci-ready`,
  `inventory`, `gen-data`, `php floor`, `php audit`, `evidence export`,
  `trace-outline`.

### Core Services (`ts/src/core/`)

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
  [ts/src/core/php-floor.ts](ts/src/core/php-floor.ts) judges runtime versions
  against the PHP2Shell patched floor per branch, and
  [ts/src/core/composer-audit.ts](ts/src/core/composer-audit.ts) turns
  `composer audit` into a gate whose denominator is the `composer.lock` package
  count. [ts/src/php/php-cli.ts](ts/src/php/php-cli.ts) wires both as
  `canary php floor|audit`. A distro build below the floor (`8.3.6-1ubuntu…`) is
  skipped, not judged: distros backport the fix under their own suffix, so the
  upstream number proves nothing. To add an advisory, add a `PhpAdvisory` and a
  test per branch boundary.
- **Trace outline:**
  [ts/src/core/trace/outline.ts](ts/src/core/trace/outline.ts) — Renders the
  last DOM in a Playwright `trace.zip` with page text masked, so the test healer
  can fix a selector without reading member data. It fails closed: text shows
  only when it is a literal in a `--known` file, and there is no switch to turn
  masking off. `CANARY_INGEST_REDACT=0` does not affect it.
  [snapshots.ts](ts/src/core/trace/snapshots.ts) follows playwright-core's
  internal trace format, which can change between Playwright releases.
- **Metadata Scanner:**
  [ts/src/core/metadata-scanner.ts](ts/src/core/metadata-scanner.ts) — Reads
  `package.json`, `tsconfig.json`, `requirements.txt`, and `pyproject.toml` to
  surface exact dependency versions for the generation prompt. Enables
  version-accurate generated imports.
- **Pattern Matcher:**
  [ts/src/core/pattern-matcher.ts](ts/src/core/pattern-matcher.ts) — Scans
  existing test files to extract naming conventions, common imports, and
  assertion style so generated tests match the project's existing patterns.
- **Domain Scanner:**
  [ts/src/core/domain-scanner.ts](ts/src/core/domain-scanner.ts) — Scans project
  source files (not tests) to extract component names, public functions, and API
  routes for injection into the generation prompt. Prevents the LLM from
  inventing symbol names.
- **Fixture Scanner:**
  [ts/src/core/fixture-scanner.ts](ts/src/core/fixture-scanner.ts) — Scans test
  fixture and helper modules to extract named exports, injected as a "Project
  Symbols" section in the prompt so generated tests import real identifiers.
- **Code Extractor:** removed in v5.0 — stripped LLM response prose; last caller
  was the orchestrator, which was removed with the keyed CLI surface.
- **Selector Healer:** removed in v3.0 — DOM-aware selector fix logic was part
  of the LLM generation pipeline (orchestrator). Replaced by the
  `/canary-debug-flake` slash command.
- **Quality Scorer:**
  [ts/src/core/quality-scorer.ts](ts/src/core/quality-scorer.ts) — Static
  analysis scorer (coverage breadth, assertion density, flakiness risk)
  returning a 0–100 composite score with letter grade. **Vestigial as of v3.0:**
  it was wired into the removed `generate`/orchestrator path and is not
  currently invoked by any live command. Retained pending a decision to re-wire
  it into the plugin flow or remove it.
- **Static Linter:**
  [ts/src/core/static-linter.ts](ts/src/core/static-linter.ts) — File:line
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
  it, including `it.each`/`it.for` tables (#1703), is in
  [ts/src/core/js-declarations.ts](ts/src/core/js-declarations.ts). The selector
  rules read only the literal passed straight to a locator call, and LINT-006
  credits a one-level same-file helper that asserts, through the declaration
  parser in [ts/src/core/local-decls.ts](ts/src/core/local-decls.ts) that
  VAC-002 uses too (#1751).
- **Vacuity Scanner:**
  [ts/src/core/vacuity-scanner.ts](ts/src/core/vacuity-scanner.ts) — The
  `canary-cassandra` detection (#612). Finds tests that pass without proving
  anything: `VAC-001` an assertion identical to the value it checks, `VAC-002` a
  target never referenced, `VAC-003` every assertion an absence observed on a
  bystander rather than on the target, `VAC-005` every assertion a trivially
  true presence check on a value the test built itself (#870).
  `VAC-002`/`VAC-003` carry a fidelity ladder (`annotated` via
  `// @covers <symbol>` over `import-inferred`); a test resolvable at neither
  tier becomes a recorded **skip**, never a pass. In a browser-driver (E2E)
  test, detected by [ts/src/core/e2e-context.ts](ts/src/core/e2e-context.ts), an
  `import-inferred` `VAC-002` is also a named skip (#971). Returns a
  `GateResult` whose `checked` counts **tests**, not files. Surfaced as
  `canary vacuity-check`.
- **Scanner baseline (#1322):**
  [ts/src/core/scan-baseline.ts](ts/src/core/scan-baseline.ts) (format,
  identity, comparison) and
  [ts/src/core/scan-baseline-run.ts](ts/src/core/scan-baseline-run.ts) (flags,
  exit codes, reports) give `canary vacuity-check` a ratchet mode:
  `--baseline <file>` fails only on findings the file does not hold,
  `--update-baseline <file>` writes it and refuses growth unless
  `--allow-growth` is passed. `canary-savant` and `canary-blackhawk` take the
  same flags through
  [agents/skills/lib/scan-baseline.mjs](agents/skills/lib/scan-baseline.mjs) and
  [agents/skills/lib/scan-baseline-run.mjs](agents/skills/lib/scan-baseline-run.mjs).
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
  [ts/src/core/promotion-verdict.ts](ts/src/core/promotion-verdict.ts) — The
  structured verdict `canary-promote-test` gates on (#477). Composes the static
  linter and the vacuity scanner into six axes, four of which gate (`soundness`,
  `assertions`, `flakiness`, `vacuity`) and two of which report (`selectors`,
  `maintainability`). Absence of a verdict is `abstain`/exit 3, never a silently
  looser or stricter promotion. **No LLM judgement can gate:** `VerdictSource`
  is a single-member union, so there is no field an LLM verdict could arrive in
  and acquire authority — `harness:test-craft` stays an optional human audit.
  Surfaced as `canary promote-check`.
- **Synthetic test data:** [ts/src/core/gen-data/](ts/src/core/gen-data/) —
  `canary gen-data --schema <path> --framework vitest` (#765). A JSON Schema
  becomes a `ShapeNode` tree (anything unsupported is an `unresolved` node with
  a reason, never a guess); a mulberry32 generator seeded with a fixed default
  (765) produces boundary, locale-timezone and unexpected-shape cases (cap 50;
  race, partial-network and accessibility are reported `notCovered`); the vitest
  emitter writes literal-only `build<Name>()` and `<name>Cases` under
  `tests/generated/fixtures/`, after running canary-blackhawk and canary-savant
  over its own output. Exit 3 when zero fields resolve or the self-check could
  not run; exit 1 on self-check findings. pytest and the TS compiler-API source
  are later slices.
- **Reporter:** [ts/src/core/reporter.ts](ts/src/core/reporter.ts) — Exports
  results to JSON or SARIF (Datadog, SonarQube, GitHub Code Scanning).
  **Vestigial as of v3.0:** it was invoked by the removed `canary generate` path
  and is not currently wired into any live command.
- **Migrator:** [ts/src/core/migrator.ts](ts/src/core/migrator.ts) — Detects
  harness-scaffolded test projects (via `harness.config.json` and `.harness/`)
  and migrates them to Canary's layout without touching existing test files.
  Invoked via `canary migrate`. `canary migrate --from <overlay> --check` is a
  no-write **freshness gate** (exit 0 in sync / 1 drift / 2 a deployed skill has
  local edits; `--json` for CI). Deployment is one-way: a per-skill content hash
  in `.canary/skills/.deploy-manifest.json` lets `--apply` refresh only
  unmodified deployed copies, never clobbering local edits.
- **Skill Registry:**
  [ts/src/core/skill-registry.ts](ts/src/core/skill-registry.ts) — Discovers
  bundled default skills and local project overlay skills (from
  `.canary/skills/`) for slash command resolution via `canary skills list`.
- **CI Environment:** [ts/src/core/ci-env.ts](ts/src/core/ci-env.ts) — Detects
  CI environment variables (`CI`, `GITHUB_ACTIONS`, etc.) to enable headless
  optimizations and force JSON output in pipelines.
- **Environment Detection:**
  [ts/src/core/environment-detect.ts](ts/src/core/environment-detect.ts) —
  Context-aware persona/environment detection (#341): `BASE_URL` from `.env` +
  `playwright.config.*`, suite-type hints, and an auditable SDET-vs-manual
  user-level heuristic (cwd + open files). Surfaced additively as the
  `environment` block on the MCP `analyze_file` response. Browser-tab detection
  is deferred to the Chrome Extension MCP Bridge (#343).
- **Personas:** [ts/src/core/persona.ts](ts/src/core/persona.ts) — the audience
  definition skills **consult** instead of hand-rolling "if tester, use simpler
  words" (#462), and the consumer the detection above never had (#341).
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
  [ADR 0031](docs/knowledge/decisions/0031-voice-never-touches-machine-output.md))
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
- **Feedback:** [ts/src/core/feedback.ts](ts/src/core/feedback.ts) — Builds a
  pre-filled GitHub issue for `canary feedback` (#345) with non-sensitive
  context (version/OS/Python/install); never env vars or file contents. (New in
  v5.12; unrelated to the removed-in-v3.0 generate-era feedback path.)

### Claude Code Plugin (`.claude-plugin/`)

Canary is also loadable as a Claude Code plugin for in-editor test generation
via slash commands.

- **MCP server:** [ts/src/mcp-server.ts](ts/src/mcp-server.ts) — FastMCP server
  exposing six tools to Claude Code: `canary__analyze_file`,
  `canary__write_test_file`, `canary__run_tests`, `canary__init_suite`,
  `canary__list_frameworks`, `canary__migrate`.
- **Manifest:** [.claude-plugin/plugin.json](.claude-plugin/plugin.json). Its
  `version` (and the `canary` entry's `version` in
  [.claude-plugin/marketplace.json](.claude-plugin/marketplace.json)) must match
  `npm/package.json`. A `chore(release)` bump must touch **all three**, plus the
  README version badge; `scripts/bump-version.mjs <version>` stamps every one of
  them, and `ts/test/version-consistency.test.ts` fails CI if they drift. (There
  is no `pyproject.toml` — the Python engine was retired in the v6.0.0 cutover,
  and the guard is a vitest suite, not pytest.)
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
  canary skills (#1210). Repo-internal skills (`canary-ship`,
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
    `deps.out`/`deps.err` interpolation and on a stale allowlist count. MCP tool
    results go through `mcpResult` (`mcp.ts`, the ADR 0051 addendum, #2044) at
    `toToolResult`, once for every tool: hidden characters shown as code points,
    the tool's own prose through `plain`, and no Markdown escaping, since the
    agent writes the values back into code.
  - `agents/skills/lib/site-kit/` (#1151): the QA site kit. Framework-free
    custom elements (needs attention, summary, feature matrix, tag groups,
    pipeline health, pass rate, failures by area, pillars, flaky, register,
    reporting) loaded by `canary-site.js` from a page's
    `<meta name="canary-feed">`. Abstentions are text in a live region; styling
    reads only `tokens.css`; no composite score (ADR 0036). Shared rules live
    beside the panels: `suites.js` decides whether a suite's latest run counts,
    `attention.js` what needs a person, `standard.js` what a project reports,
    `lists.js` the ten-row limit. Use them; do not re-decide. The kit and
    `lib/contracts/` are typed in JSDoc under `strict` (#1593). Give a
    `new Map()` or an empty list its type, or what is read from it is `any`. A
    new contract field goes in the schema and in `lib/contracts/records.d.mts`;
    a test holds the two equal. Shared types live in `lib/*.types.d.mts`,
    outside the kit `canary-barda` copies.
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
    demo feed. Guide: `docs/wiki/QA-Site.md`. An invalid feed builds nothing; a
    non-empty out dir is refused; zero runs reports ABSTAINED.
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
    [ADR 0046](docs/knowledge/decisions/0046-live-target-skills-confirmed-manifest-no-replay-no-finding.md):
    non-prod only, exit 4 on refusal, and only a human-supplied
    `--confirm <sha>` loads the executor. The SKILL.md agent layer drafts
    `flows.json`, pauses for the human at the gate and triages findings with
    Playwright MCP, and never produces a verdict. See
    [the spec](docs/changes/canary-cry/proposal.md).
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
    [the guide](docs/guides/property-test-generation.md).
- **Slash commands:** `commands/*.md`, loaded by the default `commands/` scan.
- **Activate:** load the repo root as a Claude Code plugin.

### LLM Layer (removed in v3.0)

Removed in v3.0. The provider matrix (`anthropic`, `openai`, `gemini`, `codex`,
`mock`), factory, and client are deleted. LLM generation now runs through the
host Claude Code session via `/canary-write-test` — no API key required.

### Configuration & Data

- **Framework Metadata:** [ts/src/data/frameworks/registry.json][fw-json] —
  Static definitions for framework capabilities and templates.
- **Harness Config:** [harness.config.json](harness.config.json) — Defines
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
  does. Its `cli.ts` binds to `cli`, which allows `coverage-map`. No two layers
  may allow each other (`harness-config-denominator.test.ts`): `adoption` no
  longer allows `cli`. `briefing <-> cli` is the one named exception, because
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

### Generated Artifacts

- **Playwright Tests:** `tests/generated/` — Automated tests generated by the
  agent. These are considered output artifacts and are generally excluded from
  manual review.

### TypeScript engine (`ts/`)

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
  [ADR 0029](docs/knowledge/decisions/0029-repo-relative-test-file-history-join-key.md)).
  Since #461 (schema v3,
  [ADR 0030](docs/knowledge/decisions/0030-history-schema-v3-replay-context.md))
  each run also carries a `replay` block (seed from `--seed` only, runner, Node,
  OS, arch, CI, and where the commit came from) and each test a file
  `start_index` where the report has start times; the reader accepts v2 and v3.
  Rows written before that keep their old values. Canary's own store persists
  between CI runs: the `fleet-health` job in `dogfood.yml` restores it from the
  Actions cache (keyed per branch, falling back to `main`) before `record`,
  saves it after, and annotates a warning while the store holds fewer runs than
  the flake-verdict minimum. **Retention (#1024):** `record` stays append-only
  and unbounded on write, so nothing a consumer records is dropped behind their
  back; retention is a separate, explicit verb, `canary history trim --keep <n>`
  (local NDJSON stores only — it refuses rather than no-ops when a db-url is
  configured). `fleet-health` runs it with `--keep 50` between `record` and the
  cache save, because cache entries are immutable and each run saves a fresh one
  holding the whole store (~0.125 MB gzipped per recorded run), so an unbounded
  store meant an unbounded entry. 50 sits above both read-side windows — the
  flake minimum of 10 and the 30-run analyze window — so a trim can never starve
  a reader into an abstention; `ts/test/workflow-false-green.test.ts` and
  `ts/test/history-trim-windows.test.ts` hold that ordering. New history
  consumers take the async `AsyncHistoryStore` from `makeStore()`, never
  `NdjsonHistoryStore` directly; see
  [ADR 0013](docs/knowledge/decisions/0013-history-store-async-interface.md).
  `canary rewind <run_id> --test <name>` replays one failed test from the store
  at its recorded commit in a scratch worktree and reports per dimension what
  was restored (#461, [guide](docs/guides/rewind.md)); it exits 0 or 3, never 1.
  `canary order --suite <s> [files...]` reads the same store plus the diff to
  rank test files likeliest-to-fail first, always a permutation of its input
  (#460, [guide](docs/guides/order.md)).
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
  [docs/plans/2026-07-22-ts-migration-pilot-analysis-plan.md](docs/plans/2026-07-22-ts-migration-pilot-analysis-plan.md)
  (describes the migration as it was planned; kept as a record).

### GitHub Actions (`.github/workflows/`)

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

### Mutation testing (advisory, #486)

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

## Integration with Harness

Canary integrates with the **Harness Engineering Ecosystem** by:

1. **Programmatic Access:** Exposing a `--json` flag for machine-readable
   generation outputs
2. **Layered Architecture:** A role-based layering of the TypeScript engine —
   entry and CLI on top, then feature modules (`guardian`, `analysis`,
   `history`), then `core`, over the `ui` and `util` leaves — plus a `skills` →
   `skills-lib` direction for the skill scripts and their shared library —
   enforced by `harness.config.json` and gated by `harness check-deps` in CI
3. **Mechanical Verification:** `canary recommend "<prompt>"` classifies a test
   prompt and recommends a framework without generating anything, for early
   validation by other harness agents (like `harness-planner`)

### Recommended Composition Pattern

Canary and Harness skills are **complementary, not competing**. The recommended
flow for test development combines both:

```text
harness-tdd         → discipline: write failing test first (RED phase)
/canary-write-test  → generation: AI writes the test from your description
harness:test-craft  → quality: 8-axis audit of the generated test
/canary-review-test → promotion: move from tests/generated/ to committed suite
```

`harness-tdd` owns the TDD discipline — write a failing test, watch it fail,
then implement. `/canary-write-test` can assist the RED phase by generating the
failing test stub from a description. The two entry points serve different
workflows: `harness-tdd` when writing tests yourself, `/canary-write-test` when
generating from a prompt.

One capability can carry different names across its slash-command, agent, and
skill-directory surfaces (e.g. `/canary-write-test` → agent `canary-test-author`
→ skill dir `canary-generate-test`). The **slash command is canonical**; use it
in routing docs and NL routing. The authoritative mapping lives in the
[Integration Guide](docs/guides/harness-canary-integration.md)'s "Canonical
capability names" table (#319).

For the full picture when running **both** tools — the skill disambiguation
matrix (canary-X vs harness-Y for ~10 overlap pairs), the `/canary-X` vs
`harness:canary-X` double-registration and which to prefer, the config-ownership
map (`harness.config.json` vs `.canary/` vs `pyproject.toml`/`package.json`),
the `roadmap.md` ↔ `CANARY_STATE.md` ledger roles, and the "what is the merge
gate" answer — see the
[Harness + Canary Integration Guide](docs/guides/harness-canary-integration.md).

### Harness dependency surface

Canary's **dev-time CI gates** consume the harness CLI
(`@harness-engineering/cli`). The runtime CLI shipped to users (`npm/`) stays
cleanly decoupled and depends on none of this. The consumed subcommands are:

| Subcommand         | Used by (workflow)                                 |
| ------------------ | -------------------------------------------------- |
| `ci check`         | `harness.yml`                                      |
| `graph scan`       | `harness.yml`                                      |
| `traceability`     | `harness.yml`                                      |
| `validate`         | `harness-architecture.yml`, `harness-security.yml` |
| `check-deps`       | `harness-architecture.yml`, `harness-security.yml` |
| `check-security`   | `harness-security.yml`                             |
| `check-docs`       | `harness-quality.yml`                              |
| `cleanup`          | `harness-quality.yml`                              |
| `check-arch`       | `refresh-arch-baseline.yml`, `harness.yml`         |
| `snapshot capture` | `arch-snapshot.yml`                                |

`check-phase-gate` is deliberately **not** consumed (#1155): with no phase-gate
configuration it prints "not enabled" and exits 0 over zero items, so it is
neither run directly nor left inside `ci check` (`--skip phase-gate`).
`ts/test/harness-gate-list.test.ts` binds this table to the workflows: every row
must be run by each workflow it names, and an abstaining gate may not reappear.

**Pinning (#318 A).** Every gate installs the CLI at a **pinned major** via one
workflow-level env var — `HARNESS_CLI: '@harness-engineering/cli@14'` — rather
than an unpinned `@latest`. A harness-major bump (e.g. a subcommand rename) is
therefore a **deliberate PR** that edits that one line per workflow, not a
silent CI break with nothing to roll back to.

**Fetch retry (#1533).** Because the pin floats, CI is among the first to pull a
just-published release, and the registry can 404 that release's new transitive
tarballs for a short while. Every step that only _fetches_ the CLI (the
`npm install -g`, and each `Resolve harness CLI version` probe) runs through
`scripts/retry-fetch.mjs`: 3 attempts, 10 s then 30 s apart, a `::warning::` for
every failed attempt, and red after the last. A check is never retried.
`harness-architecture.yml` resolves the version and warms the exact version
first, so `check-deps` and `validate` each run once. The one exception is
`refresh-arch-baseline.yml`, which retries inline with the same contract: its
tree is the PR head, and a branch older than #1533 has no helper.
`ts/test/harness-cli-fetch-retry.test.ts` enforces all of it.

Bumping the major is a **three-step sequence**, in this order (#545, #547):

1. **Reconcile `harness.config.json` against the new major's schema first.** Zod
   strips unknown keys silently, so a key at a path the schema stopped reading
   is dead with no error — that is how `entryPoints` left the entropy scan with
   no entry point across every run it ever made. Land the config fix on the
   _old_ pin, verified against both majors, so a later regression has an
   unambiguous blame boundary. **Moving a key to the path the schema reads is
   only half the check — the value has to be one the analyzer can act on.** The
   same key then spent its next life pointing at `ts/bin/canary.js`, and `bin`
   and `dist` are both in the analyzer's `DEFAULT_SKIP_DIRS`, so the scan ran
   with an empty root set and called all 175 scanned source files dead (#544,
   ADR 0012). A config key reads as correct the moment it stops erroring; check
   what the tool did with it. **And the same value can be needed at more than
   one path**: the entropy and perf checks build the same analyzer snapshot but
   read its roots from `entropy.entryPoints` and `performance.entryPoints`
   respectively, and only the entropy caller falls back to the other key — so
   declaring one left `harness check-perf` green and `ci check`'s perf step
   warning `Could not resolve entry points` on zero files (#638). Check each
   caller, not the key.
2. **Edit `HARNESS_CLI` in all six workflows** — `harness.yml`,
   `harness-quality.yml`, `harness-architecture.yml`, `harness-security.yml`,
   `arch-snapshot.yml`, `refresh-arch-baseline.yml`.
3. **Re-verify every subcommand in the table above on both majors**, comparing
   exit code _and_ output, not just exit code. The gates run the CLI on a bare
   checkout with no `npm ci`, so a local worktree reproduces CI exactly.

**A MINOR bump is not inert, and nothing above catches it (#694, #744, #745).**
The pin is a floating major, so `@11` silently resolves to whatever `11.x` npm
last published — four releases shipped in the eight days after 11.0.0. Two gates
compare an **absolute count** against a checked-in baseline
(`.harness/entropy-baseline.json`, `.harness/perf-baseline.json`), and that
count is a property of the analyzer as much as of this repo: 11.1.1 → 11.2.0
moved the entropy count 281 → 257 with zero commits here, because an upstream
false positive stopped firing. Both directions bite — a tightened rule blocks a
PR whose diff cannot explain the failure, and a loosened one leaves a ceiling
defending far more than the tree needs.

So both baselines record the **exact** resolved version in `harnessCli`, not the
pinned major. When CI resolves a version that no longer matches, the baseline is
stale: re-measure **in a clean worktree** (the count reads high in the main
working dir, #700) and update `measuredCount`, `measuredAt`, `harnessCli` and
`maxFindings` in the same PR. A count that falls on its own is not automatically
good news — establish whether the tree got cleaner or the detector went quiet
before lowering a ceiling to match it.

**The float stops at the resolve step (#1248).** `harness-quality.yml` resolves
`HARNESS_CLI` once and exports `HARNESS_CLI_EXACT` (`<package>@<resolved>`).
Every scan, at head and at merge base, runs `"$HARNESS_CLI_EXACT"`, so the
version passed as `--cli-version` is the version that produced the report. A
scan that re-resolved `@13` could land on a different 13.x mid-run.
`harness-security.yml` follows the same pattern (#1401). It also runs on the
`.nvmrc` Node, because a CLI dependency requires `node >=22.19.0`.
`ts/test/harness-cli-exact-pin.test.ts` parses both workflows and fails on any
scan that floats or runs before the resolve step.

**The entropy ceiling only falls, and only the merge base can prove it
(#1247).** No offline test can see a raised `maxFindings`. On a PR's merge ref,
`git show HEAD:` is the same file. On a pull request, `harness-quality.yml`
passes the base worktree's `.harness/entropy-baseline.json` to
`scripts/entropy-ratchet.mjs` as `--base-baseline`. A higher ceiling exits
**1**. A base copy that is missing or unreadable exits **3**, never 0. The perf
ceiling has the same rule (#1257): `scripts/perf-ratchet.mjs --base-baseline`
gets the `perf-base` worktree's `.harness/perf-baseline.json`, and a higher
`maxViolations` exits **1**.

**The docs-coverage floor is the third baseline (#1241).**
`scripts/docs-ratchet.mjs` fails a PR that unlinks a documented file (#865) and,
on every run, fails when coverage falls below `minCoveragePercent` in
`.harness/docs-coverage-baseline.json`. Coverage is the exact ratio of
`check-docs --json`'s file lists. harness's `coveragePercent` is rounded, so its
"18.0%" is 17.86%. The floor sits `maxHeadroom` (1 point, 23 files at 392
scanned) below the measurement, so one new undocumented file does not replay
issue #864. That headroom is a shared, absolute budget: once it is spent, the
next PR adding an undocumented file fails, and the fix is a docs link, not a
lower floor. It never auto-tightens. When coverage outgrows the headroom, the
ratchet prints the values to write. Commit them as a `chore(ratchet): restamp`
PR with `harnessCli`, as for the other two. A PR that lowers the floor fails
against the merge base's copy (`--base-baseline`). A report with zero files,
zero documented files, unparseable output or a missing report exits **3**,
never 0. Bare `harness check-docs` still exits 1 at its default
`--min-coverage 80`, and that is expected. The gate is the ratchet. Only a
markdown link in a `.md` file under `docs/` counts as documentation, matched by
path or basename. A link from `AGENTS.md` or `README.md` does not count, because
both files sit outside `docsDir`.

**Measuring the entropy ratchet locally — use a worktree, never your working
directory (#700).** The ratchet is a blocking gate, so it has to be runnable
before you push. It is, but only from a clean tree:

```bash
git worktree add ../canary-entropy origin/main --detach
cd ../canary-entropy
npx --yes -p '@harness-engineering/cli@14' harness cleanup --findings-json \
  > /tmp/entropy-report.txt || true
node scripts/entropy-ratchet.mjs --report /tmp/entropy-report.txt \
  --cli-version "$(npx --yes -p '@harness-engineering/cli@14' harness --version)"
```

`--cli-version` is not optional in practice (#744). The pin is a floating major,
so the analyzer behind this absolute count changes with no commit here — it
moved three times, most recently 147 -> 135 on the @11 -> @12 bump — the first
one the abstention caught before it landed (the @12 -> @13 bump left it at 140)
— and the ratchet abstains rather than compare a count to a ceiling calibrated
against a different instrument. Omitting the flag is itself an abstention:
"cannot verify" is a finding, not a skip. If it fires, re-measure and move
`measuredCount` and `harnessCli` together; do not silence it by deleting
`harnessCli` from the baseline.

No `npm ci` — the gates run on a bare checkout, and so should you. Verified at
`97bb15f`: CI reported **282** and a fresh worktree reported **282**, an exact
match. The same commands in a long-lived working directory reported **346**.

Every one of those +64 was a local-only artifact, and **gitignore is not what
protects you** — the analyzer's walk sets `dot: true` deliberately and reads no
ignore file at all. What keeps local junk out is upstream's hardcoded
`DEFAULT_SKIP_DIRS` list of directory _basenames_ (`.claude`, `.cursor`,
`.codex`, `.git-worktrees`, …) plus this repo's `entropy.excludePatterns`. That
is why `.claude/worktrees/` is silent and `.kiro/` is not: one basename is on
the list and the other is not, and no amount of gitignoring changes it.

**`excludePatterns` does reach dot-directories — an earlier claim here that it
could not was measurement error (#728).** This paragraph asserted, against CLI
11.1.1, that a path under an unskipped dot-directory could not be excluded by
_any_ `excludePatterns` entry. That is false, and the upstream report carrying
it (`Intense-Visions/harness-engineering#1345`) was withdrawn by its own author
as NOT_PLANNED. The eleven-row table behind it was taken at a baseline of 346 —
the long-lived-working-directory reading this very section calls confident
garbage — so every "unchanged: 346" row showed only that the number being
watched was not responsive to anything, not that the pattern was inert.

Re-measured in a fresh detached worktree at `29ad0f2`, no `node_modules`
installed, one `harness cleanup --findings-json` run per row. Taken on **CLI
12.4.0** (what the floating `@12` pin resolves to today) and reproduced
identically on 12.2.0:

| probe                                        | `excludePatterns` | findings           |
| -------------------------------------------- | ----------------- | ------------------ |
| baseline, no probe                           | —                 | 145                |
| `.kiro/skills/skill-creator/scripts/dead.ts` | none              | 147                |
| same                                         | `**/.kiro/**`     | **145 — excluded** |
| probe removed                                | —                 | 145                |

The dot-directory **is** walked (+2 with no exclusion), so everything above
about `dot: true` and `DEFAULT_SKIP_DIRS` stands unchanged. But an
`excludePatterns` entry **does** suppress what the walk finds there.

**Bounded, not settled.** This probe is a single file (+2 findings) — the same
sample size the upstream withdrawal itself flagged as insufficient, under the
heading _"Not fully excluded"_: the original report claimed 53 findings from ten
`.py` files, and that volume has never been re-run. A scale-dependent mechanism
is therefore not excluded, and the probe here is `.ts` where the original was
`.py`, so the one genuinely odd observation in the old report (`**/*.py` removed
43 findings, none of them under `.kiro`) is untested. What is established is
that the universal claim — _no_ entry can exclude _any_ such path — is false at
single-file scale.

`.kiro/**` and `.remember/**` still stay **absent** from `harness.config.json`,
but neither of the reasons previously given here is the right one. "It would
match nothing because the directory is not in this checkout" is wrong twice
over: `tests/generated/**` is also absent from a fresh checkout yet is
_mandatorily required_ by `ts/test/entropy-exclude-patterns.test.ts`, and
`ts/test/harness-config-denominator.test.ts` already worked this through for
these exact two paths — a presence check "would go red in CI on both live
entries while passing on the two that were deleted for being inert, precisely
inverted". Nor does `entropy-exclude-patterns.test.ts` refuse the shape: adding
both patterns leaves that suite green (8/8, verified), because its three
repo-rooted rules only check the glob form, repo-level gitignoring, and that no
tracked file is hidden — all of which `.kiro/**` satisfies.

The actual reason is the one that survives being on someone else's machine:
these are **untracked, machine-local paths** — `.remember` 193 files and `.kiro`
75 on a dev laptop, 0 in a fresh clone — so an exclusion for them can never be
verified by CI, which is the only place the ratchet is authoritative. The
fresh-worktree recipe carries them instead. Add an entry only when its effect
can be demonstrated in a tree CI can also see, and prove it by measurement
(before/after `harness cleanup --findings-json`) rather than by reading this
table — accepting an exclusion on trust is the failure this whole entry records.
Note the worktree recipe remains the remedy in force for these two paths; it is
only not the sole remedy _in principle_.

**Reading a red `Harness Checks` (#588).** The `ci check --json` report is ~162
KB and **is not in the job log** — do not scroll for it. Two limits eat it: the
Actions log truncates at 60 KB, and Node's stdout is async when it is a pipe, so
`process.exit()` drops the ~64 KB still buffered. Neither cut leaves a marker,
so the log reads as a complete report that happens to end early. On PR #584 it
ended after check four of nine, showing `pass/pass/warn/warn` and zero errors on
a job that failed for `arch: fail` — five checks past the cut, and a long
debugging detour before anyone captured the report to a file.

So `harness.yml` writes `harness ci check --json > harness-report.json`, prints
a per-check summary via `node scripts/harness-report-summary.mjs`, and uploads
the full report as the **`harness-report`** artifact on every run including
failures. To diagnose a red run: read the summary step for which check failed,
then `gh run download <run-id> -n harness-report` for the findings. The
summariser caps _warning_ detail at ten per check and always prints the
remainder count; error-severity findings are never capped. It exits **3** if the
report is missing or unparseable, because a summary nobody can produce is this
same condition returning, not a pass. `ts/test/workflow-false-green.test.ts`
holds the invariant for every workflow, not just this one.

**A red `arch` is two different bugs (#626).** `harness check-arch` reports the
**absolute** violation count and exits 1; the ratchet inside `harness ci check`
reports the **delta** and passes when it is zero. On a clean `main` that is
`28 issues, exit 1` sitting next to `{"name":"arch","status":"pass"}` — both
correct, neither wrong. The cost is that the ways `arch` can go red want
opposite responses and look identical:

| What happened                   | What the CI report shows | What to do                   |
| ------------------------------- | ------------------------ | ---------------------------- |
| The diff introduced a violation | `arch fail`, 0 issues    | Fix the code                 |
| check-arch counts existing debt | `arch pass`, 0 issues    | Nothing: accepted (#1208)    |
| A metric grew for a good reason | `arch fail`, 0 issues    | Write a per-PR **allowance** |

The `arch` entry is `{name, status, issues: [], durationMs}` with **zero**
error-severity issues either way, so the CI report alone cannot tell them apart
— which is how #584, #598 and #621 were each read as a defect in the author's
diff on the same day. Only `check-arch --json` carries the split
(`newViolations`, `regressions`, `preExisting`), so `harness.yml` captures it to
`arch-report.json` and passes it to the summariser, which prints one of these:
`REGRESSION`; `accepted debt` with the count, as a plain line and no warning,
when every violation is one the baseline records (#1208); `UNEXPLAINED FAILURE`
with a warning, when check-arch failed and that debt does not account for it; or
`CANNOT DISAMBIGUATE` when the detail report is missing.

**The summariser is what gates a new violation (#968).** `harness ci check`
fails on a metric regression but prints a new threshold violation as a warning
and exits 0. PR #959 merged a 2,013-line `ts/src/history` that way. So the
summary step exits **1** whenever `newViolations` is non-empty, and **3** when
the supplied arch report is unreadable. Pre-existing violations over baselined
debt exit 0. So do violations an allowance's `violationIds` covers, because
`check-arch` removes those from `newViolations` before writing the report. The
capture step's `|| true` is safe only because of that summary step (#1208);
`ts/test/arch-capture-contract.test.ts` binds the pairing — see
[arch baseline semantics](docs/knowledge/gates/arch-baseline-semantics.md).

Locally, run the same classifier rather than `check-arch` on its own:

```bash
harness check-arch --json > arch-report.json
node scripts/arch-verdict.mjs arch-report.json
```

It exits **0** for a clean tree _and_ for accepted debt, **1** only when the
change introduced something, and **3** when it cannot classify. That is the
difference that makes it worth running: `check-arch` exits 1 on a clean tree, so
nobody runs it and the ratchet's reasoning goes unread. Both paths share one
classifier (`scripts/arch-verdict.mjs`), so CI and the desk cannot drift into
different verdicts on the same report; `ts/test/arch-verdict.test.ts` pins the
classification, the exit codes, and the `harness.yml` wiring.

**Ordinary growth needs no allowance; the tolerance absorbs it (#736).**
`check-arch` compares against the HIGHER of two numbers: the baseline widened by
`architecture.regressionTolerance` (a fraction of the baseline, default **1%**),
and the highest matching per-PR allowance. With the floor tracking `main` that
tolerance is worth ~330 lines, which covers ordinary growth — #731's **+135**
and #735's **+24** would both have passed with no allowance file at all.

Write `.harness/arch/allowances/<slug>.json` only when growth **exceeds** the
tolerance: one file per PR, carrying the absolute value you measured and the
argument for it. Copy the shape of any file already in that directory, or let
`harness check-arch --update-baseline --allow-regress --reason "…"` write one.

This reverses #689's advice, and the reason is worth keeping. #689 was right
that an allowance beat a refresh _at the time_ — but only because the floor had
stopped moving on 2026-08-10 while the ceiling climbed to 32960. A 5995 gap
makes a 1% absorber worth 270, so every PR needed an allowance and the directory
grew to 22 files whose bespoke justifications read as 22 people absorbing one
stale constant. The absorber was never broken; it was measuring a fraction of a
number nobody refreshed. `ts/test/arch-baseline-freshness.test.ts` now fails as
soon as the gap outgrows the tolerance, so this cannot silently recur.

**Two mechanics that make a refresh look broken (measured 2026-08-22).**

- **The baseline is read from the BASE BRANCH, not your worktree.** Editing
  `.harness/arch/baselines.json` on a branch changes nothing about how that
  branch is judged — proven by deleting the file outright and watching
  `check-arch` still report `base=26965`. This is deliberate anti-tamper: a PR
  cannot lower its own bar. The consequence is that a refresh **only takes
  effect once it is on `main`**, so do not expect the PR that performs one to
  show the new number.
- **`--update-baseline` does not update the baseline.** At CLI 11.x **and 12.x**
  (re-verified against 12.1.0 on 2026-08-30) it writes an _allowance_ and says
  so — `Commit it — baselines.json stays byte-identical to the base` — then
  prints `✓ Baseline updated successfully.` anyway. 12.x additionally refuses
  without a `--reason` and states the allowance behaviour up front in that
  refusal, so the trap is easier to notice; the contradictory success line is
  unchanged. No CLI command rewrites `baselines.json`. Use
  `scripts/refresh-arch-baseline.mjs` (#749), which the `refresh-baseline` label
  runs for you:

  ```bash
  harness check-arch --json > arch-report.json || true
  node scripts/refresh-arch-baseline.mjs arch-report.json
  ```

  It moves `metrics["<metric>"].value` and **leaves `violationIds` untouched** —
  that keeps the aggregate ceiling moving without banking a single violation,
  which is the half of a refresh #689 rightly objected to. Verified: 1 new / 69
  pre-existing, identical before and after. It also repairs a **stale floor**
  (#1013) — the case `ts/test/arch-baseline-freshness.test.ts` fails on while
  `check-arch` itself passes: any metric whose floor sits more than one
  `regressionTolerance`-width below the highest accepted allowance is raised to
  that allowance, same narrow shape. The staleness rule (`staleFloors`) lives in
  the script and the freshness test imports it, so the two cannot disagree. It
  exits **1** when no metric regressed and no floor is stale (so the label was
  not needed) and **3** when it cannot read the report, an allowance, or the
  config, or would have to invent a value; only **0** means something was
  written.

- **The label's refresh commit does not really run the required checks
  (#1591).** The workflow pushes it as `github-actions[bot]` with
  `GITHUB_TOKEN`. GitHub does create workflow runs for that push (#1811), about
  ten, and each one shows in the Actions list as `failure` with zero jobs. Those
  runs create no check-runs, so the PR shows a green rollup with the required
  `validate` and `harness` contexts missing ("Expected — waiting"). That
  missing-context state is the tell. It is an artifact of the bot push, not a
  failure of the PR's diff; recognise the runs by `jobs total_count: 0` and a
  `github-actions[bot]` actor. The PR stays BLOCKED until a human push starts
  real runs. The workflow comments on the PR to say so. To start real runs, push
  a commit yourself:

  ```bash
  git pull --ff-only
  git commit --allow-empty -m "ci: re-run checks after baseline refresh" && git push
  ```

  If the PR is behind `main`, `gh pr update-branch <N>` starts them too. An
  agent waiting on CI for the refreshed head otherwise waits on contexts that
  never arrive.

**`baselines.json` is the FLOOR; the highest allowance is the effective CEILING
(#736).** Nothing in the tooling says this, and not knowing it has now cost two
separate investigations a full evening each, so it is written here rather than
left to be re-derived:

```bash
# the bar your PR is actually measured against
node -e "const fs=require('fs'),p='.harness/arch/allowances/';
  console.log(Math.max(...fs.readdirSync(p)
    .map(f=>JSON.parse(fs.readFileSync(p+f,'utf8')).categories?.['module-size'])
    .filter(Boolean)))"
```

`check-arch` prints the **floor** as its left operand, so its arrow reports the
repo's whole accumulated growth as though your branch caused it:

```text
[module-size] REGRESSION: 32960 > 26965 (delta: 5995)
                          ^^^^^          ^^^^^^^^^^^
                          yours          the FLOOR, not your growth
```

Your real contribution is `currentValue − ceiling`, which in practice is tens of
lines, not thousands: #731 was **+135** and #735 was **+24** against arrows
reading +5971 and +5995. Put the real delta in the allowance's `reason`, never
the printed one. Confirm the ceiling with a **bracketing probe** on a clean
worktree — append N `//` comment lines to one tracked source file and re-measure
until the verdict flips. On `main` at the time of writing, +3 passed and +20
failed, bracketing the ceiling; if the floor were the operand, +3 would have
failed too.

Three traps, each of which produced a confident wrong answer during #731:

- **A branch's total moves with main — compare deltas, never totals.** When #731
  merged, `main` went 32936 and the #735 branch went 32960 with it; its +24
  never changed. Comparing a pre-rebase total to a post-merge ceiling said "no
  allowance needed" and was wrong. Re-measure after every rebase.
- **Pass/fail cannot measure a magnitude.** A probe that only asks "did an error
  appear" is blind to any movement that stays under the ceiling. Parse the JSON
  and read `currentValue`; grepping possibly-empty output for the absence of a
  string is how a false "cleared" reading gets produced. Note `harness ci check`
  omits the metric entirely when it does not regress, so **`main`'s own value is
  not obtainable** from a clean tree — do not spend time trying.
- **Splitting a module cannot reduce `module-size`.** It is a repo-wide line
  count over `ts/src` + `npm/src` with test code excluded, so extracting ~310
  lines of `analysis/cli.ts` into a sibling moved it _up_ (32936 → 32989) — a
  new file brings its own header and imports.
- **The per-module ceiling is per directory, not per subtree (#1752).** The
  `module-size` threshold in `harness.config.json` (`maxLoc: 1800`,
  `maxFiles: 12`) is applied by harness to each directory's own files. Files in
  subfolders are not counted. On 2026-11-26 `check-arch` measured
  `ts/src/history` at 1111 lines across 10 files, while the whole tree was 5116
  lines across 34 files. So the ceiling does not bound a tree, and moving code
  into a subfolder (as `history/retention/` did) gets under it without making
  the tree any smaller. Read the threshold as a limit on one folder. A tree's
  total is bounded only by the repo-wide `module-size` ratchet above.

One consequence worth expecting rather than rediscovering: a clean tree
short-circuits the comparison, so a green `arch` on untouched `main` confirms
nothing about how much room is left.

The ledger no longer grows one file per PR. That property held only while an
allowance was the _only_ way to clear growth: each one recorded the branch's
exact value, so `main` ended up equal to the newest allowance with **zero
slack** and the next PR to touch any source file needed its own. With the floor
refreshed, the tolerance provides the slack instead.

Three things about that output are worth knowing before you read it:

- **The regression line is not a delta.** It used to print
  `module-size 26965 -> 28178`, whose **left** operand is `baselines.json`, not
  `main`. Every allowance merged since the baseline was last refreshed sits
  inside that gap, so the implied growth overstates your change by the whole
  accumulated total — and the error grows over the repo's life. In the
  #680/#682/#683/#687 batch the real contributions were **+55** and **+88**
  while the arrow implied ~1200 for both. Measure your own contribution against
  the merge base. `scripts/arch-verdict.mjs` now names both operands and says
  outright that the pair is not your delta.
- **Allowances need harness `@11`.** Under `@10` the file is ignored entirely,
  so a correct allowance looks like a no-op and the mechanism reads as broken.
  Every workflow pins `@11`; a local install can differ silently, so the verdict
  script warns when it detects an older one and says so when it cannot tell.
- **The old advice cost four PRs in one afternoon.** #680, #682, #683 and #687
  all read the `refresh-baseline` annotation, believed it, and stopped at the
  wrong conclusion. #682's author had first verified the failure against a
  pristine `main` worktree — correct methodology, wrong answer, because the
  instrument misnamed its own mechanism.

**A PR-time green now measures the tree that merges (#678, closed).** GitHub's
`strict_required_status_checks_policy` is **true** on ruleset 16189198, so a PR
cannot merge until its branch is up to date with `main`. It was **false** when
issue #660 landed, and that is what #678 is about: `actions/checkout` on
`pull_request` checks out the merge commit computed for that event — head merged
into `main` as of the last push to the **PR branch** — and base movement fires
no check run, so nothing re-measured. #660's `harness` check passed, the
identical commit failed `check-arch` on `main`, and #663 inherited the failure
and read as its cause. The state and the reasoning are recorded in
`.github/required-checks.json` under `mergePolicy`; every workflow behind a
required check also runs on `push: main` (`guardian.yml` excepted, being a
PR-diff reviewer), which stays as defence in depth.

The practical consequence of `strict` alone is that **every open PR goes stale
whenever `main` moves**, so PRs land one at a time, one CI cycle each. The fix
is a **merge queue** (ADR 0011 addendum, 2026-12-22), not turning `strict` off:
the arch, entropy and perf ratchets are absolute ceilings, so two PRs that are
each green can land red together. The queue runs every required check on the
`merge_group` event, on `main` plus every entry ahead of it, and merges only
what passed; `harness-quality.yml` runs its merge-base deltas there against
`merge_group.base_sha`. Its intended rule parameters are recorded under
`mergePolicy.mergeQueue` in `.github/required-checks.json`.

Check which state you are in before landing anything:
`gh api repos/bop-clocktower/canary/rulesets/16189198 --jq '.rules[].type'`.

- **`merge_queue` listed:** `gh pr merge <N> --auto` enters the queue once the
  PR's own checks are green. Queue several PRs at once. Do not
  `gh pr update-branch` first, and do not `--admin`: `main` has no bypass list
  and the queue is the ratchet guarantee. A PR that drops out of the queue
  failed on the combined tree; read its `merge_group` run.
- **Not listed:** repo-level auto-merge waits rather than updating a branch, so
  `gh pr update-branch` is how you satisfy the gate — run it, let the checks
  re-run, and auto-merge takes it from there.

Any new required check must trigger on `merge_group` with no `paths:` filter,
and must not read a pull-request-only value (`github.event.pull_request.*`,
`github.base_ref`) without a `merge_group` fallback, or the queue entry times
out or the check goes green over nothing. `ts/test/workflow-false-green.test.ts`
fails on either.

Related: `harness-architecture.yml` does not run the architecture ratchet. Its
job runs `harness check-deps` and `harness validate`; neither reads
`.harness/arch/baselines.json`. That is why it can be green while a local
`harness check-arch` exits 1 — two different commands, not one gate disagreeing
with itself. The workflow used to be called **Architecture Enforcer** and its
job `enforce`, which is how that non-existent disagreement cost real hours in
issue #678. Issue #698 renamed both, to **Dependency & project validation** and
`deps-and-validate`. The ratchet itself lives in the `harness` check
(`harness ci check` plus the `check-arch` detail report that
`scripts/arch-verdict.mjs` classifies). Do not put "architecture" back in that
job's name unless it actually runs `check-arch`.

**The arch ratchet measures layers and cycles from harness 13 (#1164).** Through
12.x three of its seven metrics were 0 by construction: `circular-deps` parsed
no file, and `layer-violations` and `forbidden-imports` ran with `layers: []`
(Intense-Visions/harness-engineering#2235), so their `0` in `baselines.json` and
`timeline.json` before the `@13` pin is an abstention. 13.0.0 fixed all three;
on the bump `circular-deps` found two real `import type` cycles in `npm/src`
that `harness check-deps` (the `deps-and-validate` job and the `deps` step of
`harness ci check`) had never reported. Layer direction and cycles are now gated
by both. `check-deps` reads only files its layer patterns match, and until #1443
no pattern matched `npm/src`, so a cycle planted there passed it and failed only
the ratchet (#1422). `npm/src` now has two layers, `npm-cli` over the published
`npm-reporter` leaf, and `ts/test/analysis-scope-rehearsal.test.ts` plants
value, `import type` and layer-breach edges there against the real CLI (it
abstains out loud where `harness` is not on PATH, which includes the
`ts-validate` job). At desk speed, `ts/test/import-graph-acyclic.test.ts` checks
both `ts/src` and `npm/src`. **Test fixtures are outside both analyzers**
(#1443): `architecture.excludePatterns` and `entropy.excludePatterns` carry
`**/test/fixtures/**` plus `**/test/fixtures/**/.*/**`, the second because the
entropy analyzer matches without `dot: true` and would otherwise still count a
fixture under a dot-directory. A deliberately broken fixture no longer needs
declaring anywhere. `scripts/arch-verdict.mjs` prints `NOT MEASURED` only for a
dependency metric the report's `measurements` block cannot show ran. See
[arch-baseline-semantics](docs/knowledge/gates/arch-baseline-semantics.md).

**A metric that silently improves is a finding (#688).** The arch analyzer skips
55 directory names outright (`coverage`, `dist`, `build`, `bin`, `out`,
`target`, `deps`, `obj`, `vendor`, …) plus every dot-directory, so a source
directory whose name collides is never walked. Splitting
`ts/src/guardian/coverage.ts` into `ts/src/guardian/coverage/` dropped the
reported `module-size` by the exact size of the code that had just moved there,
while `ts/.gitignore`'s `coverage/` rule made the files unstageable and
invisible to prettier as well. Unlike the rest of this section that fails
**open**: the gate reports better than reality and the ratchet gains headroom it
did not earn. `scripts/source-visibility.mjs` guards both mechanisms and prints
the exact line count the gate cannot see; it runs against the real tree in
`ts/test/source-visibility.test.ts` and abstains with exit **3** rather than
passing when it enumerates nothing.

```bash
node scripts/source-visibility.mjs          # 0 clean, 1 hidden source, 3 abstain
node scripts/source-visibility.mjs --json   # the report, machine-readable
```

**`traceability` used to abstain in CI and call it `pass` (#729, fixed).** Of
the nine checks `harness ci check` prints, `traceability` was the one whose
verdict did not depend on the commit at all. It is a pure function of
`.harness/graph/graph.json`, which is **gitignored** (`.harness/.gitignore`) and
was built by **no workflow** — the one invocation that would have built it was
commented out in `guardian.yml`, with a note saying graph fidelity was declined
deliberately. Upstream's `runTraceabilityCheck` loads the graph and, when the
load fails, returns an empty issue list; the reporter renders empty as `pass`.

So `pass traceability 0 issue(s)` on every CI run meant the check **did not
run**, and the first `warn` anyone saw was not a regression — it was the check
running for the first time, at a desk. Proven on one commit, two ways:

```bash
harness ci check --json   # graph present  -> warn traceability 1 (988ms)
git clone . /tmp/cisim    # what actions/checkout produces
(cd /tmp/cisim && harness ci check --json)  # no graph -> pass traceability 0 (4ms)
```

The duration was the only tell in the report, and nobody reads a duration.

**What closed it.** `harness.yml` now runs `harness graph scan` before
`ci check` — **deliberately without `|| true` or `continue-on-error`**, because
a build step that silently no-ops puts CI straight back into the same false
green (~5s and ~15MB here, so there is no cost argument for making it optional).
It then captures `harness traceability --json` and hands it to the summariser,
which reads the denominator through `scripts/traceability-verdict.mjs` and
**exits 3** when the report is missing, unreadable, or carries zero
requirements. `pass` over an unknown denominator is no longer a reachable
output. At the desk:

```bash
harness graph scan
harness traceability --json > traceability-report.json
node scripts/traceability-verdict.mjs traceability-report.json  # 0 measured, 3 abstained
```

Note the shape a bare checkout actually produces, since it is what the guard
reads — `harness traceability --json` exits 2 and writes an object, not the
array of specs:

```json
{ "error": "No knowledge graph found. Run `harness graph scan` first." }
```

Two consequences worth knowing before reading the number:

- **A worktree borrows the main worktree's graph.** `resolveGraphDir` falls back
  to the main checkout when the local `.harness/graph` is missing, so a fresh
  worktree can report a verdict computed from a graph built days ago against a
  different tree. `harness graph scan` (~6s) rebuilds it locally first.
- **The `verified_by` half is effectively blind.** On a freshly scanned graph,
  42 of 43 requirement nodes carry `requires` (code) edges and **one** carries a
  `verified_by` (test) edge, so `coveragePercent` is ~2%. Only the default
  `minCoverage: 0` keeps that from failing the repo wholesale — do not set
  `traceability.minCoverage` without first checking what the edges actually say.

The single warn on `main` is spec drift, not a coverage gap: Success Criterion 2
of `docs/changes/canary-instrument/proposal.md` names the Python-era
`span_reader.read_traces()`, while the shipped export is `readTraces()` in
`agents/skills/claude-code/instrument/scripts/span_reader.mjs`, tested in
`agents/skills/test/canary-instrument.test.ts`. `docs/changes/**` is a **dated
record** — the same exclusion `ts/test/harness-config-doc-claims.test.ts` makes
— so it is not rewritten to match today's names. Expect that warning to persist;
it is now the check's one real finding rather than the only sign it ever ran.
`ts/test/traceability-abstention.test.ts` holds the mechanical claims above —
originally that no workflow built the graph, now that exactly one does and that
the summariser abstains without it.

**`roadmap sync` requires `--no-state-change` (#595).** It is deliberately
absent from the table above — no workflow runs it, and none should. Run it only
through `node scripts/roadmap-sync.mjs`, which appends the flag unconditionally;
`ts/test/roadmap-sync-guard.test.ts` fails any executable surface that invokes
the bare command.

The flag is upstream's CI-safe mode: planning fields and labels converge, but no
issue's open/closed state is patched. Without it, `statusMap` maps a roadmap row
of `done` to a **closed** issue, so a hand-edited row that drifts ahead of
reality can close someone's open bug, and `reverseStatusMap` reopens one the
other way. Closure belongs to the PR-merge auto-done path, which is tied to work
actually landing.

Two related facts worth not rediscovering:

- A row links to a ticket through `- **External-ID:** github:owner/repo#N`, an
  _optional extended field_ serialized beside
  `Assignee`/`Priority`/`Updated-At`. It is not one of the five documented
  fields (`Status`, `Spec`, `Summary`, `Blockers`, `Plan`), so it is easy to
  conclude no link field exists. All 121 rows carry one — 47 as of #628, plus
  the three added for #626/#590/#629, then #481/#544/#590 archived and
  #633/#634/#638 filed in their place, then 27 shipped rows archived by the
  2026-09-14 `roadmap-groom --check-issues` reconciliation, then 11 more
  archived and #550 removed as `NOT_PLANNED` on 2026-09-22, then
  `canary-batwoman` linked to #749 and 5 shipped rows archived on 2026-09-29,
  then the canary QA site row linked to #1151 on 2026-10-05, then the
  canary-huntress row (#617, closed `NOT_PLANNED` by ADR 0021) archived on
  2026-10-16, then the canary-blackalice row linked to #1524 on 2026-10-28, then
  the TestTracker quarantine-ledger row linked to #1321 on 2026-11-06, then four
  Intake rows linked to #1637/#1636/#1632/#1267 by issue-fleet on 2026-11-23
  (ADR 0043), then 55 Intake rows backfilled on 2026-11-23 for every open
  `route:roadmap` issue that had none (#1437, ADR 0043), then 5 shipped rows
  (#1321/#1437/#1438/#1636/#1637) archived on 2026-11-23, then the Intake row
  linked to #1659 by issue-fleet on 2026-11-23, then five Intake rows linked to
  #1666/#1669/#1670/#1672/#1673 by issue-fleet on 2026-11-23, then four Intake
  rows linked to #1682/#1680/#1681/#1678 by issue-fleet on 2026-11-24, then five
  Intake rows linked to #1685/#1686/#1691/#1692/#1693 by issue-fleet on
  2026-11-24, then the shipped ingest-reporter row (#603) archived on
  2026-11-24, then six Intake rows linked to #1716/#1718/#1704/#1703/#1700/#1713
  by issue-fleet on 2026-11-25, then nine Intake rows linked to
  #1791/#1793/#1743/#1781/#1745/#1764/#1746/#1747/#1773 by issue-fleet on
  2026-11-30, then two Intake rows linked to #1801/#1800 by issue-fleet on
  2026-12-01, then five Intake rows linked to #1616/#1567/#1555/#1217/#1820 by
  issue-fleet on 2026-12-02 (four of them `route:roadmap` issues rerouted by
  other lanes without a row), then two Intake rows linked to #1060/#1575 on
  2026-12-02 after security-fleet rerouted them without a row, then three Intake
  rows linked to #1841/#1849/#1836 by issue-fleet on 2026-12-07 (#1836 a
  `route:roadmap` issue routed earlier without a row), then the manual case
  review row linked to #1884 on 2026-12-20, then eleven Intake rows linked to
  #1867/#1861/#1874/#1901/#1858/#1900/#1903/#1902/#1894/#1892/#1857 by
  issue-fleet on 2026-12-21. The count is of LINKED rows, and every row in the
  roadmap is linked, so `--check-issues` abstains on none of them — and
  `Priority`, serialized in that same extended group, is populated on every one
  of them.
- **The `route:*` label vocabulary is canary's half of the `issue-fleet`
  contract (#1071, ADR 0034).** `issue-fleet` computes a route per triaged issue
  and has nowhere to put it; the skill is vendored under
  `~/.claude/plugins/marketplaces/harness/` and overwritten by every CLI
  release, so the durable half lives here. 11 labels: one `route:<fleet>` per
  destination (`adr`, `cicd`, `cleanup`, `craft`, `docs`, `perf`, `pr`,
  `roadmap`, `security`, `test` — the installed roster minus the `fleet-command`
  conductor, the `issue-fleet` producer, and its documented Non-destinations
  `ideate-fleet` and `bug-fleet`, whose labels #1216 deleted), plus
  `route:unroutable`. **`route:unroutable` is a label, not an absence** — a
  missing route label means "not yet triaged", and collapsing those two is the
  silent drop. `node scripts/route-queue.mjs ensure-labels [--apply]` reconciles
  the vocabulary (it only ever CREATES);
  `node scripts/route-queue.mjs report [--json]` prints the denominator — routed
  / unroutable / untriaged / conflicted, which sum to the examined count — and
  exits **3** on a zero denominator. It also lists the `route:roadmap` issues
  with no `**External-ID:** github:<owner>/<repo>#N` row in `docs/roadmap.md`
  (ADR 0043, #1438; JSON `unrowedRoadmap`). That count is advisory and never
  changes the exit code; an unreadable roadmap, an unknown repo, or zero rows
  for this repo prints `could not check` (JSON `null`), never 0. **The report
  never passes `--label` to `gh issue list`**: that filter lags writes and
  under-reports (seen twice during the #1071 triage run), so the denominator is
  read off each issue's own labels. `ts/test/route-labels.test.ts` asserts the
  flag's absence from recorded `gh` argv, not just that the count looked right.
  Two route labels on one issue is reported as `conflicted` and never
  auto-resolved.
- `tracker.labels` in `harness.config.json` filters sync to `harness-managed`.
  Before the linked issues were labelled it examined **2 of 30** — an
  effectively blind gate that reported a real number nobody read. All 121 rows
  now carry an `External-ID` (#596, #601–#619, #628, #626/#590/#629) and sync
  reports `would create 0`. `scripts/roadmap-denominator-check.mjs` now keeps it
  that way: the wrapper runs it before every sync, and it exits 3 unless
  **every** linked row points at a labelled issue — naming the blind ones, not
  counting them. **Adding a row therefore means labelling its issue in the same
  change**, or the check flips a green repo to abstaining. The invariant is
  exact rather than a coverage ratio on purpose (51 of 52 open issues carry the
  label today; the one that does not is #587, an upstream harness defect this
  repo tracks but cannot schedule), so a floor would either sit low enough to
  miss the 2-of-30 case or fire on every new bug report. **The invariant runs
  one way only — row → labelled issue — so the two inverse drifts are unguarded
  and have both happened: a row outliving its closed issue (the #481, #544 and
  #590 rows still read `backlog`/`in-progress` hours after the work merged) and
  a labelled issue with no row (#638, filed labelled and rowed only later).
  Neither moves the check off exit 0.** Grooming after a merge is therefore a
  manual step with no gate behind it: run
  `node scripts/roadmap-groom.mjs --apply` once the row's `Status` is `done`. An
  unreadable tracker exits 3 as well — cannot-verify is a finding, not a skip.
  `HARNESS_BIN` skips the preflight for the offline contract tests, and says so
  on stderr rather than skipping silently.
- **`--apply` replaces issue bodies, and no flag disables it.** `updateTicket`
  sets `patch.body` from the row's `Summary`, so patching a linked issue
  overwrites whatever a human wrote there with the roadmap's one paragraph. With
  every row linked, one `--apply` would flatten 47 issue bodies — the evidence
  in #486, the design notes in #591–#594, the provenance in #601–#619.
  `--no-state-change` guards open/closed only. This is why #601–#619 were filed
  directly rather than through sync's create path: the command has no
  create-only mode, so creating 19 would have meant patching 19. The wrapper
  therefore **refuses `--apply` unless `--i-know-this-rewrites-bodies` is also
  passed** — a speed bump rather than a prohibition, since pushing the roadmap
  over the tracker is a legitimate thing to decide once it is decided rather
  than defaulted into. Exits 2 without it, before spawning anything.

**Every field value is ONE physical line, and the roadmap files are therefore
prettier-exempt (#628, #630).** Harness's roadmap parser reads a
`- **Key:** value` field by taking one line. Wrap the value and it keeps the
first line and silently discards the rest — no error on either side. Measured
before the fix: a `shard` + `regen` round-trip took the file from **40,525 bytes
to 11,640**, 71% of it gone, while the file looked maintained the whole time.

The contract covers `docs/roadmap.md` **and `docs/roadmap-archive.md`**, because
`scripts/roadmap-groom.mjs` moves rows between them verbatim. Guarding only the
first left the archive in exactly the broken shape the guard exists to remove —
measured 2026-08-08, 60 of its 63 rows carried a wrapped `Summary` and
`prettier --check` reported the file clean while holding it that way. A row
moved back into `docs/roadmap.md` for reopened work would have returned
truncated (#630).

Five things keep it correct, and they are not interchangeable:

- Both files are listed in `.prettierignore`. This is not tidiness and not dead
  config. `.harness/hooks/quality-warner.js` runs `prettier --check` on **every
  file written in this repo** and blocks on violation, and prettier's
  `proseWrap: "always"` treats a long single-line field as a violation — so
  without that entry the hook makes a correct roadmap literally unwritable, and
  pushes any edit back to the broken shape. That is what kept the file drifting.
  **The exemption is resolved relative to the current working directory** —
  prettier looks for `.prettierignore` in the CWD, so `npx prettier --write`
  from `ts/` reflows the roadmap as if the entry did not exist. Run prettier
  from the repo root, and never point it at this file.
- `ts/test/roadmap-field-contract.test.ts` is the only thing that **fails** on a
  wrapped field, and it asserts its denominator twice over: a scan matching zero
  fields is an abstention rather than a pass, _and_ the number of fields
  inspected must equal the number of field-shaped lines. Non-zero only proves
  the scanner ran; the equality proves it ran over everything, which is what
  catches a demoted `####` row heading, a `*` bullet, or an indented field
  hiding a wrapped value beneath it.
- **The test derives its file list from `.prettierignore` rather than naming
  files (#630).** It globs the `docs/roadmap*` entries there and scans each —
  that prefix, not a broad `docs/`, so exempting an unrelated doc from
  prose-wrap does not enrol it in a guard demanding roadmap grammar. So the
  exempted set and the guarded set are the same set _mechanically_ — a file
  cannot be exempted from prose-wrap without being enrolled in the guard, and
  there is no second list to forget. It additionally fails if a
  `docs/roadmap.d/` shard directory is committed without an ignore entry, which
  is the one way new roadmap markdown could arrive unguarded.
- **A content floor catches truncation, which the wrap check structurally cannot
  (#630).** "Is the next line a continuation?" answers _no_ for a value cut down
  to its first physical line — one line, no continuation, spotless. So a
  `Summary` of ≥60 characters that ends mid-sentence (no sentence-final
  punctuation, no closing delimiter) is a violation naming its row. The floor
  abstains below 60 rather than guess, and applies to `Summary` only: `Spec`,
  `External-ID`, and `Blockers` legitimately end on any character, and a check
  that fires on correct content is a check that gets suppressed. A whole-file
  byte floor was rejected — a normal `roadmap-groom --apply` legitimately
  shrinks `docs/roadmap.md`, so the number would need raising to pass, and a
  floor that gets raised to pass is not a floor.
- **`docs/roadmap.md` depends on its `markdownlint-disable-file MD013` comment
  to keep a required check green.** No CI job _formats_ `docs/` — the format
  gate covers `ts/` and `agents/skills/` only — but `markdownlint` in
  `docs-lint.yml` _lints_ every markdown file in the repo with no path filter,
  and it is required in `.github/required-checks.json`. Unwrapping the fields
  took the file from 12 long lines to 51, so losing that comment turns a
  required check red and blocks every merge. The upstream roadmap serializer is
  known to strip the header block — via `promote` (#273) and via a `shard` +
  `regen` round-trip (#629, reproduced on CLI v10.2.0 and v11.1.1; reported
  upstream as `Intense-Visions/harness-engineering#1328`) — which is why the
  field-contract test asserts the directive is present rather than leaving it to
  the opt-in local pre-commit hook.
- **The comment block's second half is guarded separately, because losing it
  fails nothing.** The MD013 directive turns a required check red, so its loss
  announces itself; the machine-managed note below it is the only in-file record
  of why the file is prettier-exempt and must not be reflowed, and no gate reads
  it. `ts/test/roadmap-comment-guard.test.ts` asserts the note survives in the
  live file, pins the block `scripts/roadmap_comment_guard.mjs` restores to be
  byte-identical to it (a guard that restores a stale header is worse than
  none), and covers the guard's own contract — including the partial strip where
  the directive is pasted back by hand and the note stays gone.
- `scripts/roadmap-sync.mjs`, `scripts/roadmap-groom.mjs`, and
  `harness roadmap promote` write the file directly and bypass the hook. Any new
  writer must emit one-line fields.

If sharded output is ever committed, add `docs/roadmap.d` to `.prettierignore`.
That is the whole change: the guard reads that file, so every shard enrols
automatically and the exempted set and the guarded set cannot drift apart.

**Priority is `P0`–`P3`, populated, and validated on read (#628).** The enum is
fixed by the upstream harness schema, which hard-fails with
`Valid priorities: P0, P1, P2, P3` rather than warning — verified by injecting a
`P9`. Each level is a predicate you can evaluate against a row, not a mood:

| Value | The row qualifies when                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------- |
| `P0`  | A check in `.github/required-checks.json` is red, is wrong, or would become wrong on merge.                   |
| `P1`  | Reproducible from a consumer-facing CLI or skill invocation, **or** it has an open PR or worktree.            |
| `P2`  | Enabler: at least two other rows name it as a blocker, or it de-duplicates an implementation across ≥3 sites. |
| `P3`  | Net-new capability; no other row depends on it.                                                               |

Seeded from blast radius — how far a failure reaches — so gate integrity
outranks consumer-facing correctness, which outranks enablers, which outrank
net-new. The seeding is a starting position, not a ranking anyone must defend:
the point of the field existing is that re-prioritising is now a one-line edit
instead of a re-derivation from issue bodies.

**Generated hooks carry local edits (#318 C).** Several hooks under
`.harness/hooks/` are **harness-generated** but hand-edited in canary (commit
`6be522e`): `quality-warner.js` blocks on real violations, `format-check.js`
targets the edited file (else the block is a no-op), and `telemetry-reporter.js`
is kept non-blocking. A `harness init`/regeneration would silently clobber
these. `scripts/check_hook_customizations.mjs` (run as
`node scripts/check_hook_customizations.mjs` in `harness-quality.yml`; it has no
unit test of its own) turns that into a **loud CI failure** — if it trips,
re-apply the edits from `git show 6be522e`. The durable fix is generator-side
preservation, filed upstream.

**Arch trend surface (#318 C).** `arch-snapshot.yml` runs
`harness snapshot capture` weekly and appends `.harness/arch/timeline.json` —
the architecture time-series that feeds `harness snapshot trends`, alongside the
`.harness/security/timeline.json` ledger refreshed by `harness-security.yml`.
Its `circular-deps`, `layer-violations` and `forbidden-imports` series are flat
zeros through harness 12.x because nothing was measured (#1164); read the
pre-`@13` points as missing data, not as a clean trend.

**A missed cron run turns red.** A schedule that stops firing produces no failed
run, so it makes no sound. `arch-snapshot.yml` and the weekly leg of
`harness-architecture.yml` were dark from 2026-09-14 for four Mondays while both
reported `active`. The `:00` slots are the first ones GitHub drops under load,
so every cron here sits off the top of the hour.
[`scripts/schedule-staleness.mjs`](scripts/schedule-staleness.mjs) fails when a
workflow's last `schedule` run is older than its window. It abstains (exit 3)
when there is no run on record, or when the API fails. It runs from
`schedule-watchdog.yml` on push to `main`, which does not go through the
scheduler. A new cron must be added to that workflow's list;
`ts/test/schedule-staleness.test.ts` fails if one is missing.

**Ledger updates land on a standing branch, never on `main` directly (#548).**
Both workflows above commit to a fixed branch (`chore/arch-timeline`,
`chore/security-ledger`), force-update it each run, and write a compare link to
the job summary. **Opening the PR is a human step.** Two separate repo settings
force this shape, and both were discovered the hard way:

- Ruleset `16189198` on `main` carries a `pull_request` rule with
  `bypass_actors: []`, so a direct push from any actor — `github-actions[bot]`
  included — is rejected with `GH013`. There are zero bot commits on `main` in
  the repo's history.
- `can_approve_pull_request_reviews` is `false` on this repo, so `gh pr create`
  from a workflow is refused with _"GitHub Actions is not permitted to create or
  approve pull requests"_ (run `30976556644`). Flipping it would also grant
  every workflow the ability to approve PRs, so it stays off.

Both workflows previously pushed straight to `main` and swallowed the rejection
with `|| echo`, reporting success while delivering nothing.
`ts/test/workflow-false-green.test.ts` fails the build if any of those patterns
return, including a side-branch push that does not announce itself.

**The push is a separate job, and only it can write (#1426).** Both workflows
run a floating `@harness-engineering/cli` through `npx`, and `actions/checkout`
leaves the job's token in `.git/config`. So each is split. The scan job
(`security`, `snapshot`) runs at `contents: read` and uploads the files it
refreshed as an artifact. The push job (`ledger`, `push`) holds
`contents: write` and runs no registry code. It downloads the artifact under
`runner.temp` and copies only the named files into the checkout, then does the
standing-branch push above. `security` is still the required check. `ledger` is
skipped on PRs, so `.github/required-checks.json` lists it as advisory.
`ts/test/workflow-hygiene.test.ts` fails on a top-level `contents: write`
outside its allowlist (`wiki-sync.yml` only; #1439 took `release.yml` off it by
moving `contents: write` down to its publishing jobs), and on `npx` in a write
job of either workflow. `ts/test/ledger-push-jobs.test.ts` runs the push jobs'
own scripts against a local bare remote.

`refresh-arch-baseline.yml` has the same split, with no standing branch (#1463).
`measure` runs the CLI and the PR-head `scripts/refresh-arch-baseline.mjs` at
`contents: read` with no token left in the checkout. `push` holds only
`contents: write`, checks out the commit `measure` read, and pushes to the PR's
branch only if that branch is still at that commit. `consume-label` holds only
`pull-requests: write`, and so does `ci-remedy-comment` (#1591), which runs only
when `push` reports `pushed=true` and tells the PR how to re-run its required
checks. All four are advisory in `.github/required-checks.json`. The label is
what runs this path, so `ts/test/refresh-baseline-push-job.test.ts` runs the
write jobs' scripts against a local bare remote.

A force push is last-writer-wins, so every job that force-pushes runs under a
`concurrency:` group with `cancel-in-progress: false` (#1427). Overlapping runs
queue, and a running push is never killed. A group serialises runs but does not
order them, so it is enough only where the newest run is also the right writer.
The push jobs above run only on push to `main` and regenerate from it. The
required `security` scan job carries no static group, so its PR runs never queue
behind `main`. Its workflow's group (#1979, below) is keyed per PR and falls
back to the SHA, so each PR and each `main` commit has a group of its own.
`release.yml`'s `advance-latest` is different: its runs finish in the order
their publish finishes, not tag order, so its step moves `latest` only when the
release is the highest stable `vX.Y.Z` tag (`scripts/highest-stable-tag.mjs`)
and is otherwise a logged no-op. Since #1481 its group is keyed per tag
(`latest-tag-<tag>`), so close releases never cancel each other's pending
advance. Two runs can then both pass the guard, so the push is a
compare-and-swap (`--force-with-lease=refs/tags/latest:<sha>`) on the `latest`
SHA read before the guard. A rejected push re-runs the guard once against the
fresh state, and a second rejection fails the step.
`ts/test/workflow-hygiene.test.ts` fails on a force push with no group, and
`ts/test/release-advance-latest.test.ts` runs the `latest` step against a local
bare remote, including a racing run.

**A superseded PR push is cancelled, and npm installs are cached (#1979).**
Every `pull_request` workflow declares a group keyed per PR. The eight that
gained one in this change, plus `harness.yml` and `browser-e2e.yml` (#2024), use
`${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}`
with `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`, so a push
to `main` or a dispatch keys on its SHA and is never cancelled.
`workflow-run-cost.test.ts` fails if any PR workflow can cancel a push run.
`leak-gate.yml` keeps its non-cancelling group (#1582). Every job that runs
`npm ci` either restores `cache: npm`, keyed on the lockfiles it installs, or is
listed as deliberately uncached with its reason: `release.yml` `publish`
(`id-token: write`, #1977), both `guardian.yml` jobs (`pull-requests: write`),
and `site-deploy.yml` `build` (it builds what gets published).
`ts/test/workflow-run-cost.test.ts` fails on a new `npm ci` job that is in
neither list, and on a cached job that holds a write scope.
`ts/test/workflow-path-coverage.test.ts` (#1978) walks what `browser-e2e.yml`'s
job reads, and fails when a file is outside its `paths:` globs.

**Supply-chain invariants hold for every workflow (#1750, #1267).**
`ts/test/workflow-supply-chain.test.ts` fails the build when any of these
breaks:

- Every remote `uses:` names a full 40-hex commit SHA plus a `# vX.Y.Z` comment,
  and each action repo has one pin across all files. A tag can be moved and a
  SHA cannot. Dependabot's `github-actions` entry rewrites the SHA and the
  comment together. To bump by hand, resolve the tag with
  `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`, and if that returns an
  annotated tag, dereference it through `git/tags/<sha>`.
- Every workflow declares a top-level `permissions:` block.
- Every job sets `timeout-minutes` below GitHub's 360 default, at about 3× its
  recent p90 runtime and never under 5. A hung `npx` fetch then fails in minutes
  rather than hours. A job that legitimately gets slower needs a deliberate
  bump.
- `release.yml` `publish` refuses a tag whose commit is not an ancestor of
  `origin/main`. A shallow checkout, a failed fetch of `main`, or a bad SHA also
  fails the run. None of them skips the check.
- `docs-lint.yml` runs an exact `markdownlint-cli` version.

## Agent Behavior

### Branch Hygiene Before Code Changes

Before making any code changes, check the current branch:

1. Run `git branch --show-current` (or equivalent) to identify the active
   branch.
2. If the current branch is `main`:
   - Do **not** start writing or modifying code yet.
   - Propose a branch name following the [Branch Naming](#branch-naming)
     convention based on what the user is asking for.
   - Ask: _"You're on `main`. Should I create branch `<suggested-name>` for this
     work?"_
   - Wait for confirmation, then create and switch to the branch before
     proceeding.
3. If already on a feature/fix/chore branch, proceed normally.

This applies to documentation too. `main` is protected on GitHub: every change,
including a documentation-only commit (`AGENTS.md`, `README.md`, `CLAUDE.md`,
and so on), needs a pull request, and a direct push is rejected. Always create a
branch and open a PR, even for a one-line doc fix.

### No silent abstention (the denominator rule)

**A check that verified zero items has abstained, not passed.** This is the
project's most-violated invariant and the reason for issue #508: canary ran
effectively broken in a consuming repo for ~7 weeks while every surface reported
green.

Every gate, doctor check, and analysis command must:

1. **report its denominator** — how many items it actually verified; and
2. **treat denominator-zero as a distinct, loud outcome** — exit `3` for gates,
   an unmissable warning line for advisory commands.

"Skipped" never aggregates into "passed". See
[ADR 0009](docs/knowledge/decisions/0009-exit-3-reserved-for-abstained.md) for
the exit-code vocabulary and
[ADR 0010](docs/knowledge/decisions/0010-conformance-registry-as-gate-registry.md)
for how it is enforced. The concrete shapes this has taken here — each with the
PR that found it — are catalogued in
[false-green detection](docs/knowledge/gates/false-green-detection.md); the arch
gate's own reading traps are in
[arch baseline semantics](docs/knowledge/gates/arch-baseline-semantics.md).

The two traps, both of which have bitten this repo:

- **The denominator is not the finding count.** Zero flaky tests across 500 runs
  is a genuine clean fleet; zero across zero runs is an absent measurement. If
  you key the abstention off `findings.length`, you will nag on exactly the
  repos doing best — and a tool that nags gets muted.
- **Unknown is not zero.** A surface that _cannot_ determine its denominator
  reports unknown (`precision: null`, an optional `countRuns?()`) and does not
  abstain. Inventing an abstention is its own dishonesty.

#### New-gate checklist

A new gate is **not done** until every box is ticked:

- [ ] The command returns a `GateResult` (`{ checked, findings, skipped? }`) and
      routes its summary line + exit code through `gateOutcome` — the engine
      helper in `ts/src/core/gate-result.ts`. Never re-derive the decision.
- [ ] It is classified **gate** (exit-code contract → exit 3) or **advisory**
      (warn loudly, exit 0), and the classification is defensible out loud.
- [ ] The abstention output names **why** the denominator collapsed and the
      **first fix step**. A bare "abstained" is half a bug report.
- [ ] `--json` carries `checked` and `abstained` additively. If the payload is a
      bare array with nowhere to put them, leave stdout parseable and put the
      notice on **stderr**.
- [ ] It has a **row in the conformance registry** for its layer, whose fixture
      collapses the denominator through the **real command** and asserts both
      the loud outcome and the absence of the old success copy.
- [ ] A **control test** proves a non-zero denominator still renders the normal
      result — otherwise you have traded a false green for a false alarm.
- [ ] Any existing test that asserted the old silent green is **rewritten, not
      deleted**. Those pins are where the bug was ratified; losing them loses
      coverage of the real clean path.

Registry files, one per runtime layer:

| Layer  | Registry                                         |
| ------ | ------------------------------------------------ |
| engine | `ts/test/gate-conformance.test.ts`               |
| npm    | `npm/scripts/__tests__/gate-conformance.test.js` |
| skill  | `agents/skills/test/gate-conformance.test.ts`    |

Skill CLIs are self-contained and cannot import the helper; they mirror its
wording via a local `ABSTAINED_LINE` and are held to it by their registry.

### Git measurement traps (merge status and commit ranges)

Two git numbers look authoritative and are not. Both bit an agent pruning stale
worktrees in #1087; the underlying shape is catalogued in
[false-green detection](docs/knowledge/gates/false-green-detection.md).

**Squash-merge makes ancestry the wrong question.** This repo squash-merges, so
a merged branch's tip is never an ancestor of `main`.
`git merge-base --is-ancestor HEAD origin/main` therefore reports **every**
merged branch as unmerged — 6 of 6 in the run that found this.
`git diff --stat origin/main HEAD` is no better: an old branch shows a
thousand-line diff purely from divergence, which reads as unlanded work. Acting
on either number means hoarding dead branches, or the dangerous reading, that
landed work never merged.

Ask instead:

```bash
gh pr list --head "$BRANCH" --state all --json number,state
git cherry origin/main HEAD    # '-' = already upstream, '+' = not
```

**A range against a missing ref counts zero without measuring.**
`git log --oneline "origin/$BRANCH..HEAD" | wc -l` returns `0` when
`origin/$BRANCH` does not resolve — which is the normal state after GitHub
deletes a branch on merge. Zero-because-nothing-resolved is spelled exactly like
zero-because-verified-clean. This is the denominator rule above, in a check an
agent writes for itself: confirm the ref first with
`git ls-remote origin "refs/heads/$BRANCH"` and report "upstream deleted —
cannot measure" rather than `0`.

Before deleting any worktree or branch, the safe sequence is: working tree clean
→ stash count → PR state → `git cherry`. Never a single number.

### Three test-design rules (the shape a user hits, not the shape you had in mind)

Three rules, each drawn from a specific shipped bug. They share one theme: the
tests exercised the shape the author was thinking about, and the failure lived
in the shape a user actually hits. All three are cheap reviewer questions; the
third column says which are mechanically enforced today, so nobody assumes a
rule is covered by CI when it is a habit, or re-implements one that already
runs.

| Rule                                         | Came from | Enforcement today                   |
| -------------------------------------------- | --------- | ----------------------------------- |
| 1. Every default needs a test that omits it  | #369      | **Review question.** Not automated. |
| 2. Anything persistent needs a removal test  | #456      | **Review question.** Not automated. |
| 3. Fixtures need one case at realistic scale | #457      | **Partly automated** — see below.   |

#### 1. Every default must have a test that omits the flag

`pr-check --diff` defaulted to a bare `git diff` — working tree vs. index, which
is **empty on a clean CI checkout**. Every existing test passed a diff
explicitly via `--diff -`, so **the default path had no coverage at all**, and
the gate silently scoped zero paths and exited 0 across roughly five downstream
PRs.

For each CLI option with a fallback, write one test that **omits** it and
asserts the fallback's behaviour. Ask it in review even when the suite is green:
this class fails by _silence_ rather than by error, so nothing else surfaces it.

**Why it is still a review question.** It looks mechanical — enumerate options
with `.default(...)`, cross-reference against argv arrays in tests — and the
cross-reference is the part that does not hold up. A test can reach the default
path through a testkit helper, a fixture argv, or a `deps` override, and a
checker that reads argv arrays literally reports the well-tested commands as
uncovered. That is the `LINT-005` outcome (0-for-157 actionable) waiting to
happen, so it stays a question until someone can resolve "did any test take the
default path" without guessing. Tracked for a real answer rather than declared
done.

#### 2. Anything persistent needs a removal test

`mark-authored` wrote a sentinel and had a test proving it. Nothing tested that
it ever went away — so when the clearing half (`guardian_precommit.py`) was
deleted as dead code, a half-deleted contract survived a full language port and
**silently disabled Tier-2 authoring permanently** in any clone that used it.

For every artifact the engine creates on disk, write a test proving it is
removed or expires. The write half is the interesting-looking one to test; the
clear half is the one whose absence is invisible.

#### 3. Where output size scales with input, test one realistic upper bound

The guardian's sticky comment had no size cap. GitHub rejects a body over 65,536
characters and the post path reports that as "could not post", so on a large PR
the gate produced **nothing**. Every fixture had a handful of findings; a
downstream audit found a real 27,316-character comment (141 findings), already
42% of the ceiling.

**Partly automated.** `ts/test/guardian-comment-size-cap.test.ts` holds the
scaled fixture for the surface that was actually bitten. There is no general
checker, and a general one is probably the wrong shape — "output scales with
input" is a property of a specific surface, not a pattern a linter can spot.
When you add a surface whose output grows with its input, add its own scaled
fixture next to that one.

### Naming and capability vocabulary

Two pieces of shared vocabulary have a single authoritative source. Both exist
because the alternative — every author re-deriving the meaning — already
produced shipped contradictions.

#### `Tier-0` and the three capability axes

A skill's capability is three independent properties, not a point on a scale:

- **deterministic** — same input, same output, or not.
- **network** — needs to reach outside the repo, or not.
- **agent** — invokes a model, or not.

**`Tier-0` is the conjunction of all three: deterministic, no network, no agent
or LLM.** It is the only tier number with a repo-wide meaning, it is
mechanically enforced (`ts/test/guardian-agent-tier.test.ts` asserts the
guardian's Tier-0 engine imports no agent module), and nothing may claim it
without satisfying all three.

`Tier-1` and `Tier-2` are **not** repo-wide vocabulary. They are valid only
inside `canary-pr-guardian`, where they name that skill's phases (the agent
audit and the authoring pass). They are not CLI values:
`canary guardian pr-check` has no `--tier` option, and the engine reads the
requested tier from `canary.guardian.pr.tier` in `harness.config.json`. A skill
with internal phases names them for what they do — `canary-savant` has a static
pass and a confirming pass — and states the three axes in prose rather than
claiming a number.

Two unrelated scales also use the word "tier" and are out of scope:
`canary doctor`'s check provenance (engine vs overlay) and the vendored harness
agent definitions' violation severity. See
[ADR 0015](docs/knowledge/decisions/0015-skill-capability-vocabulary.md).

`canary-batwoman` (#749) is the **first shipped skill that requires the
network** — it reads run history and closing pull requests through `gh`. That is
stated as a property on the network axis, never as a tier: the four
deterministic offline detectors (`canary-savant`, `canary-blackhawk`,
`canary-cassandra`, `canary-katana`) sit at no number that batwoman is one step
above. An unauthenticated `gh` does not degrade to a clean report; every
affected file becomes an `abstain` naming the failure, because cannot-verify is
a finding.

It is also the first thing here to use **both** kinds of persona at once — a
harness persona for its CI trigger, a canary persona for its output register.
The two share only a word; see
[ADR 0016](docs/knowledge/decisions/0016-two-meanings-of-persona.md) before
assuming they are one mechanism.

`canary-cry` (#608) states its axes per command: `validate`, `matrix` and
`report` are deterministic, no network, no agent (Tier-0, enforced by
`agents/skills/test/canary-cry-tier.test.ts`); `run` is non-deterministic and
needs the network (a live app), with no agent; the SKILL.md agent layer is an
agent and never produces a finding.

#### `canary-*` names

[`docs/naming-registry.md`](docs/naming-registry.md) is the one place a
`canary-*` name is minted. Claim the name there **before** you put it in a
roadmap row, an issue title, or a skill directory.
`ts/test/bop-name-registry.test.ts` fails when those surfaces disagree with the
registry. Three name collisions happened while the only safeguard was a prose
warning; when two claims collide, the better thematic fit keeps the name and the
later claimant renames.

#### `coverage-map`: coverage, not health

`canary coverage-map` asks whether every journey is covered at every depth. A
cell measures coverage, not health: `covered` means a test at that depth ran
inside the window, and a failing test adds a marker instead of changing the
state (ADR 0056). Health (pass rate, flakiness) belongs to `canary history` and
`canary-flake-hunter`. Its deployable discovery is the full inventory of the
tree; `canary-critical-areas` is the backlog view that ranks where to test next.
Do not describe either as the other.

### Trusted MCP hierarchy

When a task can be done through an MCP tool, choose in this order and stop at
the first that fits:

1. **harness** — `mcp__harness__*` tools and harness skills. The first choice
   for any task with a harness equivalent (review, planning, validation,
   context, graph, etc.).
2. **canary** — the canary MCP bundle (`mcp__plugin_mcp-bundle_*`: canary,
   context7, playwright) and the `canary-*` skills. The first choice for
   anything **test-related** (generation, analysis, CI readiness, framework
   migration).
3. **Third-party MCP** — everything else (`gh`/GitHub, Atlassian, Gmail, Vercel,
   Supabase, …). Use **only** when no harness or canary option covers the task.

Before reaching for a third-party MCP, confirm no first-party (harness, then
canary) tool or skill fits. This is enforced advisorily by the
`prefer-first-party-mcp` PreToolUse hook, which injects a reminder when a
third-party MCP tool is invoked (it never blocks). See also the global
instruction to prefer harness-engineering and canary skills.

---

## Development Workflow

### First-time clone setup

Run once after cloning to activate the shared pre-commit hook:

```bash
git config core.hooksPath .githooks
```

Use the relative `.githooks`, not an absolute path, so each worktree runs its
own branch's hook. The session siren (`hooks/canary-session-siren.sh`, check 6)
reports a checkout where this step was skipped or set differently (#1240). It
also reports a `.git/hooks/pre-commit` that differs from the committed one,
because that stale copy is what runs whenever `core.hooksPath` is unset. The
siren only reports. It never sets the config itself. A repo that does not track
`.githooks/pre-commit` gets no finding from this check.

The hook (`.githooks/pre-commit`) does two things automatically on every commit:

- Runs `markdownlint` on staged `.md` files — catches MD040 and other violations
  before they reach CI.
- Re-runs `node scripts/security_ledger.mjs` and restages its outputs only when
  the commit stages a ledger input (`.harness/security/timeline.json`,
  `.harness/security/supply-chain.json`, `docs/SECURITY_LEDGER.md`, or the
  script itself). Unrelated commits leave the ledger alone; CI
  (`harness-security.yml`) is its canonical writer (#1446). The ledger's
  supply-chain line comes from the sidecar `scripts/supply_chain_audit.mjs`
  writes, and reads "not measured" when nothing was audited (#1436). It informs
  and gates nothing.

Then install the Python test dependency (pytest) into the `python3` on your
`PATH` — the same interpreter the tests spawn:

```bash
python3 -m pip install -r requirements-dev.txt   # or: mise run setup:python
```

Canary ships no Python, but some tests execute a real `python3 -m pytest`: the
canary-savant pytest-integration tests in `agents/skills/` and
`ts/test/order-pytest-conftest.test.ts` (#1030). CI installs from the same
`requirements-dev.txt`. Without pytest, `agents/skills` prints
`pytest not installed — skipped 3 integration tests` and skips them — they did
not pass, they did not run. Under `CI` (or `CANARY_REQUIRE_PYTEST=1`) the same
gap **fails** the run instead, so an abstention can never turn the required
"Skills (JS)" check green (#1239, `agents/skills/test/pytest-precondition.ts`).

### Quality gates

**The gates run from `ts/`, and there are four of them.** Run each separately —
a chained one-liner hides which link failed, and silence means it did not run:

```bash
cd ts
npm run build         # tsc -p . + copy-data
npm run typecheck     # tsc --noEmit over tsconfig.check.json (src + test)
npm run format:check  # prettier: ts sources + .github/workflows/*.yml
npm test              # vitest run --coverage
```

`npm/` has its own suite: `npm test`, or `npm run test:coverage` for the same
tests under c8 with the floors in `npm/.c8rc.json`, which is what CI runs. Every
file in `npm/src` counts, loaded by a test or not; only files that compile to no
code are left out, and the run names them. The PR guardian reads this report
together with the one from `ts/` (#1444, ADR 0024).

The typecheck gate reads `ts/tsconfig.check.json`, not `ts/tsconfig.json`. The
build config is emit-shaped (`rootDir: src`, `outDir: dist`) and so cannot also
cover `test/`; the check config extends it, adds the test tree, and emits
nothing. Only `test/fixtures/` is excluded — those files are deliberately broken
sample input for the scanners. See #759 and
`ts/test/typecheck-denominator.test.ts`, which fails if that exclusion widens.

There is **no `lint` gate** and no linter to run one: the repo uses no ESLint by
decision, and the `protect-config` hook blocks AI-authored linter configs. The
one exception is a test, not a gate:
`agents/skills/test/lib-portability.test.ts` calls ESLint's in-process `Linter`
(devDependency of `agents/skills`, no config file) to prove the vendored `lib/`
passes `no-undef` in a consumer repo (#1234). Prettier is the formatting gate,
and it covers `.github/workflows/*.yml` too (#1237). Workflow `run:` scripts are
linted by the advisory `actionlint` job in `workflow-lint.yml` (#1238); markdown
is gated separately by `docs-lint.yml` via `markdownlint-cli`. `agents/skills/`
carries its own `test` / `typecheck` / `format:check` for the skill bundles. Its
`test` needs a built engine — run `npm run build` in `ts/` first:
canary-cassandra delegates to `ts/dist`, and a vitest `globalSetup`
(`agents/skills/test/engine-precondition.ts`, #1221) fails the run once with
`ts/dist missing` when it is absent, and warns when `ts/dist` is older than
`ts/src`.

**The repo root is not a gate surface.** There is no root `package.json` in this
repository — `/package.json` and `/package-lock.json` are gitignored as
per-machine markdownlint scratch (issue #244), because CI runs
`npx --yes markdownlint-cli@<exact version>` and never installs a root node
project. A root manifest you find in your checkout is a local file no review or
CI job has ever seen; #672 was one that still ran `ruff check agent tests` long
after `agent/` was deleted in the v6.0.0 cutover, so `npm run lint` at the root
reported on nothing. Ignore any root manifest, or delete it. The invariants are
pinned by `ts/test/root-manifest-not-a-gate.test.ts`.

### CHANGELOG entries

**A user-facing PR writes its own `CHANGELOG.md` entry under
`## [Unreleased]`.** User-facing means the PR title is a Conventional Commit of
type `feat`, `fix` or `perf`, or any type marked breaking with `!`. `chore`,
`docs`, `test`, `ci`, `refactor`, `style` and `build` are exempt. Put the bullet
under `### Added`, `### Changed` or `### Fixed` and cite the **issue** number:
the release cut matches entries by issue, not by PR. Agent lanes (bug-fleet,
roadmap-fleet and the rest) write the entry in the same PR as the change.

The advisory `CHANGELOG entry` check (`changelog-entry.yml`, #1418) warns when a
user-facing PR adds no line inside that section. It parses the section
boundaries of the file at the PR head, so a line added under a released version
does not count, and a blank line or a bare `###` heading does not either. To opt
out, put this line in the PR body (not in a code block or HTML comment):

```text
Changelog: none — <reason>
```

The reason is required. An opt-out without one is refused and still warns. A
missing entry leaves the job green, with a `::warning` and a job-summary line.
The job goes red only when the check **abstains** (exit 3): the title is not a
Conventional Commit of a known type, git cannot read the diff, the diff lists no
files, or `CHANGELOG.md` has no `## [Unreleased]` heading. The logic is in
`scripts/check_changelog_entry.mjs`, tested by
`ts/test/changelog-entry-check.test.ts`.

### Workflow steps

1. **Requirement Analysis:** User provides natural language requirements.
2. **Classification:** Canary identifies the target testing framework and
   language using [ts/src/core/classifier.ts][classifier].
3. **Scaffolding:** Canary generates the initial test structure using
   [ts/src/core/scaffolder.ts][scaffolder].
4. **Execution:** Tests are executed via [ts/src/core/executor.ts][executor].
5. **Iteration:** Based on test results, the orchestrator handles self-healing
   using feedback from the executor.

## Key Agents

- **Canary:** The primary test generator.
- **Harness Sub-agents:** Used for architectural enforcement, planning, and
  verification of Canary's own codebase.

[wiki-home]: docs/wiki/Home.md
[arch-deep-dive]: docs/wiki/Architecture-Deep-Dive.md
[harness-int]: docs/wiki/Harness-Engineering-Integration.md
[llm-config]: docs/wiki/LLM-Providers-and-Configuration.md
[self-healing]: docs/wiki/Self-Healing-and-Feedback-Loop.md
[classifier]: ts/src/core/classifier.ts
[scaffolder]: ts/src/core/scaffolder.ts
[executor]: ts/src/core/executor.ts
[recommender]: ts/src/core/recommender.ts
[fw-registry]: ts/src/core/framework-registry.ts
[fw-json]: ts/src/data/frameworks/registry.json
[adr-0035]:
  docs/knowledge/decisions/0035-versioned-two-layer-qa-data-contract.md
[adr-0045]: docs/knowledge/decisions/0045-tool-review-ledger-first-contract.md
[adr-0052]: docs/knowledge/decisions/0052-the-suite-says-what-it-covers.md
