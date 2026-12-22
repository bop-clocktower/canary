---
project: canary
version: 3
created: 2026-05-20
updated: 2026-08-12
---

# Skill Discovery Convention

This spec defines how Canary discovers skills at runtime, enabling downstream
overlay repositories to extend Canary's behavior with zero application code.

## Overview

**Goals:**

1. **Zero-fork extensibility** — Teams with company-specific test workflows
   extend Canary by dropping skill files into `.canary/skills/` without forking
   or patching Canary's source code.
2. **Filesystem-based discovery** — Canary walks from CWD to the nearest `.git`
   boundary and collects all `.canary/skills/` directories, making skills from
   any ancestor directory automatically visible.
3. **Global availability** — Skills installed in `~/.canary/skills/` are
   available in every Canary session regardless of working directory, enabling
   use from the Claude web extension, scratch directories, and anywhere outside
   a project checkout.
4. **Deterministic precedence** — Local project skills > global home-dir
   skills > bundled skills; among local overlays, the closest to CWD wins.
5. **Bundled executable skills** — Overlay skills may ship deterministic code
   alongside prose (via `cli:` / `entry:` frontmatter) and invoke it via
   `canary skills run`.
6. **Auto-deployment via `canary migrate`** — Skills declare which project
   shapes they target via `deploy_to` frontmatter;
   `canary migrate --overlay <path>` copies matching skills into the target repo
   automatically.
7. **CI safety for executable skills** — In non-interactive / CI contexts,
   executable skills require explicit opt-in (`--allow-executable-skills`) to
   prevent silent code execution from untrusted overlays.

## Success Criteria

1. **Discovery completeness:** `canary skills list` from any subdirectory of a
   project returns all skills reachable by walking to the `.git` boundary —
   bundled and overlay, in precedence order.
2. **Precedence correctness:** When a local overlay and a bundled skill share
   the same `name`, `canary skills list` and `canary skills run` resolve to the
   overlay skill, provided its frontmatter declares `overrides: <name>`. The run
   then prints
   `<name>: running <tier> copy <path>, overriding the bundled skill` to stderr.
   Without the declaration, `canary skills run` refuses the skill and exits 2,
   and `canary skills list` marks it `[error]`. This applies to every tier above
   bundled (ADR 0055, #1972).
3. **Path-escape rejection:** Any `cli:` path that resolves outside the skill
   directory after symlink resolution causes `canary skills run` to fail with a
   clear error; the skill still appears in `canary skills list`.
4. **CI guard:** In a context where `CI=true` or `sys.stdin.isatty()` is False,
   `canary skills run` exits non-zero unless `--allow-executable-skills` is
   passed. Markdown-only discovery is unaffected.
5. **Executable invocation:** `canary skills run <name> -- arg1 arg2` invokes
   the declared `cli:` script with CWD set to the skill directory and args
   forwarded; exit code is propagated.

## Assumptions

- **Runtime:** Python >=3.10 (Canary runtime requirement; all skill discovery
  code is Python).
- **Git repository:** Discovery walks to a `.git` boundary. A project with no
  `.git` root will discover only CWD-local `.canary/skills/` directories.
- **Filesystem access:** Canary reads `.canary/skills/` directories; write
  access is not required for discovery or prose skills.
- **No auto-install:** `cli:` skill dependencies are the skill's responsibility
  to declare (via `requires:`) and install; Canary **verifies** declared runtime
  requirements (`canary doctor`) but never installs them.

## Background

Canary ships bundled skills (harness-prescriptive agents) that live inside the
`canary-test-ai-agent` repository. Teams who need company-specific test
generation workflows — custom frameworks, internal conventions, house-style
assertions — should not fork Canary. Instead they place skill files in a
well-known directory and Canary discovers them at runtime.

This mirrors the engine ↔ company-overlay relationship (e.g. an `engine` repo
and a separate `company-overlay` repo): the engine is separate from the overlay.
Extension is a filesystem convention, not a Python entry-point or subclass.

## Skill File Format

Every discoverable skill is a Markdown file with YAML frontmatter:

```text
---
name: <skill-name>
description: One-line description shown in canary skills list
deploy_to: [api, e2e_ui]   # optional — shapes this skill deploys to via canary migrate
install_workflows: [templates/ci.yml]  # optional — see "Workflow templates"
workflow_template_version: 1           # optional — stamped into the deploy manifest
requires: [python3>=3.10]  # optional — runtime tools doctor verifies (see below)
cli: scripts/cli.py        # optional — see "Bundled Executable Code"
# or:
# entry: my_pkg.cli:main   # optional — alternative to cli, mutually exclusive
---

# Skill title

Skill body — prescriptive instructions for the agent.
```

The `name` field is the identifier used for deduplication and override. The
`description` field is surfaced by `canary skills list`. The `deploy_to`,
`requires`, `cli`, and `entry` fields are optional — see the sections below.

### `deploy_to` — auto-deployment targeting

Skills that should be automatically copied into consuming repos during
`canary migrate --overlay <path>` declare a `deploy_to` list:

```yaml
deploy_to: [api, e2e_ui]
```

| Value            | Deploys to (detected from)               |
| ---------------- | ---------------------------------------- |
| `api`            | pytest / Playwright API shape            |
| `e2e_ui`         | Playwright / Cypress E2E / browser shape |
| `frontend_unit`  | vitest / jest shape                      |
| `performance`    | k6 shape                                 |
| `load`           | locust shape                             |
| `mobile`         | WebdriverIO (`wdio.conf.*`) shape        |
| `accessibility`  | axe-core shape                           |
| `visual`         | BackstopJS shape                         |
| `contract`       | Pact shape                               |
| `mutation`       | Stryker shape                            |
| `integration`    | testcontainers shape                     |
| `synthetic_data` | faker / SDV shape                        |
| `all`            | any detected shape                       |
| _(absent)_       | never auto-deployed                      |

The full shape vocabulary is `TEST_SHAPES` in `ts/src/core/test-shapes.ts` — the
list the classifier and probes are typed against, and the one
`canary overlay lint` accepts. It also names shapes no probe detects yet
(`security`, `chaos`, `observability`, `static_analysis`, `property`,
`llm_eval`); those deploy when a consuming repo sets `canary_shape` to them
explicitly. Any other value is accepted with a lint warning, for the same
reason.

A skill with no `deploy_to` is still discoverable via `canary skills list` from
within a checkout — it just won't be copied during migration.

### `install_workflows` — GitHub Actions templates

A deployable skill may also ship workflow templates that `canary migrate`
installs into the consuming repo's `.github/workflows/`, so adoption produces a
running workflow rather than an inert file under `.canary/skills/`:

```yaml
install_workflows: [templates/canary-guardian.yml]
workflow_template_version: 2
```

Paths are relative to the skill directory and may carry a `<shape>:` prefix to
select a variant (`api:templates/guardian-api.yml`); a prefixed entry installs
when its shape is anywhere in the same resolved shape **set** that `deploy_to`
matches against (or when the prefix is the `all` sentinel), so a monorepo
resolving both `api` and `e2e_ui` installs both variants. Install is
one-directional but **not** overlay-owned: absent → written, identical → no-op,
different → reported and left alone unless `--force` is passed — as `outdated`
when the installed file is unmodified since canary wrote it, `conflict` when it
was edited locally or has no recorded provenance. A template declared by a skill
that the deploy phase itself skipped as locally edited is reported `withheld`
and no bytes are written, in the dry run and under `--apply` alike (#667) — it
was never sound to skip a skill for local edits and then write that same skill's
files into `.github/workflows/` anyway. `workflow_template_version` is recorded
in `.canary/skills/.deploy-manifest.json` so a corrected template can be offered
to repos that already adopted an earlier one. Full rules:
[Tracked Overlays — Workflow templates](../guides/tracked-overlays.md).

### `requires` — runtime requirements (verified by `canary doctor`)

A skill may declare the runtime tools it needs so `canary doctor` can verify
them in a consuming repo and report a named, remediable failure — instead of the
skill failing cryptically at first run:

```yaml
requires: [python3>=3.10, node>=20]
```

- Each entry is a token: a **command** (`node`) with an optional **version**
  constraint using `>=`, `>`, or `==` and a dotted numeric version
  (`python3>=3.10`). Presence is checked against `PATH`; a version is read
  best-effort from `<command> --version`.
- `canary doctor` verifies the `requires` of every **installed** skill (overlay
  / global / local) via its `engine:skill-requirements` check. A missing or
  too-old command is a failure; a present command whose version can't be read
  never fails. Bundled skills ship inside the engine and are out of scope for
  that check, but still declare `requires` so the contract stays fully adopted.
- **Distinct from harness `capabilities:`.** This is the runtime-environment
  axis (is the interpreter installed?). Harness's _planned_ `capabilities:`
  field (Intense-Visions/harness-engineering#558) is a different, orthogonal
  axis — the Claude Code tool/network/file access a skill is _permitted_ to use.
  The field names are kept separate on purpose.
- **Provisional (v1).** Only command-presence + version tokens are defined.
  Non-command capability tokens (e.g. browser bundles) are intentionally not yet
  invented; an unparseable token is reported as unverifiable, never a failure.

The `cli` / `entry` fields are optional and let a skill declare bundled
executable code — see the next section.

## Bundled Executable Code

Some skills ship more than prose. An overlay might need to emit company-style
templates, parse runtime artifacts, post results to an internal dashboard, or
run deterministic transforms that no LLM should re-derive. The engine ↔
company-overlay pattern handles this by letting a skill directory ship a
`scripts/` tree alongside `SKILL.md`. Canary adopts the same convention.

A skill that bundles executable code looks like:

```text
.canary/skills/<name>/
  SKILL.md              # required — frontmatter declares cli or entry
  scripts/              # conventional location for bundled code
    cli.py              # or package.json + src/, pyproject.toml + …, …
    tests/
```

Two ways to declare the entry point in frontmatter — exactly one, never both:

- **`cli:`** — filesystem path, relative to the skill directory, of an
  executable script or binary. Canary invokes it as a subprocess with CWD set to
  the skill directory so relative paths inside the bundled code resolve
  correctly. The script chooses its own runtime (`#!/usr/bin/env python3`,
  `#!/usr/bin/env node`, a compiled binary, etc.). This is the primary form —
  used by filesystem-local overlay skills.

- **`entry:`** — Python `module:callable` string. Canary imports the module and
  calls the callable in-process with `argv` forwarded. Reserved for skills
  bundled as installed Python packages where Canary is already running in a
  Python environment that has the module on `sys.path`. Canary does **not**
  auto-install dependencies for `entry` skills.

The directory shape under `scripts/` is otherwise unstructured — overlay
maintainers pick the language and package layout that fits the work. `scripts/`
is convention, not enforcement; the only requirement is that the path declared
in `cli:` resolves inside the skill directory after symlink resolution (see
Security below).

### Discovery semantics

- Skills with `cli:` / `entry:` are discovered the same way as markdown-only
  skills (filesystem walk, precedence rules below).
- The markdown body of an executable skill is **still consumed by agents** — the
  executable is additive, not a replacement. An agent reading the skill to learn
  how to behave does not need to invoke the bundled code; a workflow that needs
  the deterministic behavior calls `canary skills run <name>`.

### Invocation tiers

`canary skills run <name>` resolves a skill through one of two tiers, and says
which one it used (#756):

| Tier             | Applies to             | What happens                                            | `determinism`   |
| ---------------- | ---------------------- | ------------------------------------------------------- | --------------- |
| **1 — target**   | `cli:` / `entry:`      | The declared target is spawned (or imported) and run    | `deterministic` |
| **2 — dispatch** | no `cli:`, no `entry:` | The skill's workflow is resolved and handed to a caller | `agent-applied` |

Tier 2 exists because a skill with no script used to be unreachable — no
orchestrator, CI step, or sibling skill could invoke it at all. Canary has no
agent runtime, so dispatch does not _apply_ the workflow; it resolves the skill
and returns its contract (identity, `requires`, and the SKILL.md body with the
frontmatter stripped), labelled `agent-applied` so a consumer never merges it
with a deterministic detector's findings unlabelled. `--json` emits that payload
as a machine-readable envelope.

Dispatch executes nothing, so it is **not** gated by
`--allow-executable-skills`; that flag guards spawning a `cli:` target's code. A
skill that cannot be dispatched (unreadable SKILL.md, or a file that is all
frontmatter and no body) exits **2** with the reason — never an empty result
that reads like a run that found nothing.

## Bundled Skills

Canary ships one layer of bundled skills:

| Location                                    | Format           | Purpose                                               |
| ------------------------------------------- | ---------------- | ----------------------------------------------------- |
| `agents/skills/claude-code/<name>/SKILL.md` | Nested directory | Prescriptive harness skills invoked by harness agents |

A flat `agents/skills/*.md` file is not a skill. The flat slash-command tier
(`/canary:generate`, `/canary:init`, `/canary:migrate`) was retired in #1217:
the plugin never loaded those files, and discovery no longer reads them. Use the
`canary-generate-test` skill (`/canary-write-test`) and the `/canary-init` and
`/canary-migrate` commands (`commands/*.md`) instead.

The bundled root is resolved **relative to the engine's own compiled location**,
three directories above its `core/` module — never relative to the working
directory. That resolves to `<repo>/agents/skills` in a checkout and
`<pkg>/agents/skills` in the published npm package, so the package must ship an
`agents/` directory or every bundled skill becomes invisible at any cwd (#757 —
`npm/scripts/build-engine.mjs` stages it, and `package.json#files` publishes
it).

Because discovery ignores the cwd for this tier, `canary skills list` can never
report "none" without also reporting **where it looked**: an empty result prints
the abstention line plus each of the four roots and whether it existed.

## Local Overlay Convention

Local skills live in `.canary/skills/` under any directory in the project tree:

```text
.canary/
  config.json          # existing Canary config (provider, key, etc.)
  skills/
    <skill-name>/
      SKILL.md         # required — skill content + frontmatter
```

Canary walks from the current working directory up to the nearest `.git`
boundary, collecting every `.canary/skills/` directory it finds along the way.
This means a skill placed at the repo root is visible from any subdirectory.

### Example overlay repository

An overlay repo contains only skill directories — no application code, no
`pyproject.toml` at the root, no `canary` dependency declaration. Skills can be
markdown-only or ship bundled code via `scripts/`:

```text
acme-overlay/
  .canary/
    skills/
      acme-api-test/
        SKILL.md                  # markdown-only: prescriptive guidance
      acme-contract-test/
        SKILL.md
      acme-dashboard-sink/
        SKILL.md                  # frontmatter: cli: scripts/cli.py
        scripts/
          cli.py
          pyproject.toml
          tests/
  README.md
```

When a developer clones the overlay and installs `canary-test-ai` (the base),
Canary discovers every skill from any subdirectory of the checkout. Markdown
skills are read as prose; code-bearing skills are invocable via
`canary skills run`.

## Discovery Tiers

Canary discovers skills from four tiers, lowest to highest priority:

| Tier        | Location                                       | Source label | Notes                                                                        |
| ----------- | ---------------------------------------------- | ------------ | ---------------------------------------------------------------------------- |
| **Bundled** | Shipped with the canary package                | `bundled`    | Harness prescriptive skills                                                  |
| **Overlay** | `~/.canary/overlays/<overlay>/.canary/skills/` | `overlay`    | Tracked overlays added via `canary overlay add`; each overlay is a git clone |
| **Global**  | `~/.canary/skills/`                            | `global`     | Available in every session; install here for Claude web extension use        |
| **Local**   | `.canary/skills/` walking up to git root       | `local`      | Project- or repo-specific; highest priority                                  |

Overlay skills are discovered by scanning the clone directories under
`~/.canary/overlays/` — the loader never reads `~/.canary/overlays.json` (that
registry is written only by the `overlay` commands). An overlay clone is laid
out exactly like a project checkout, so its `.canary/skills/` are found by the
same nested-skill scanner.

### Installing a skill globally

```bash
mkdir -p ~/.canary/skills/my-skill
cp /path/to/SKILL.md ~/.canary/skills/my-skill/
```

After this, `canary skills list` shows the skill under **Global skills** from
any directory — inside or outside a repo, including from the Claude web
extension or a scratch directory.

## Precedence Rules

1. Local project skills always win over global, overlay, and bundled skills with
   the same `name`.
2. Global home-dir skills win over overlay and bundled skills with the same
   `name`.
3. Overlay skills win over bundled skills with the same `name`. Among multiple
   overlays, they are visited in sorted directory-name order and a later overlay
   overrides an earlier one of the same skill name.
4. Among multiple `.canary/skills/` directories found while walking to the git
   root, the one closest to CWD wins (most-specific wins).

Full precedence, lowest to highest: **bundled < overlay < global < local**.

## CLI Discovery

```bash
# List all discoverable skills from the current directory
canary skills list

# Show file paths as well
canary skills list --verbose

# Invoke a skill: its cli/entry target, or its workflow via the dispatcher
canary skills run <name> [-- arg1 arg2 ...]

# Emit a dispatched prose skill's labelled payload as JSON
canary skills run <name> --json
```

`canary skills list` groups skills by tier and marks code-bearing skills with
`[cli]` or `[entry]` so the distinction from markdown-only skills is visible at
a glance:

```text
Bundled skills:
  /canary-add-framework  Add a new testing framework to Canary's registry end-to-end.
  /canary-write-test     Generate a framework-appropriate test from a natural-language requirement.

Overlay skills (example-org-example-overlay — override bundled):
  /example-api-test      Generate API contract tests for the example service.

Global skills (~/.canary/skills/ — override overlay):
  /acme-login-helper     Log in as a test user on any ACME environment.

Local overlay skills (override global):
  /acme-api-test         Generate company-style API contract tests.
  /acme-dashboard-sink   Post test reports to an internal dashboard.  [cli]
```

`canary skills run <name>` resolves the skill via the precedence rules, verifies
the declared `cli:`/`entry:` target is inside the skill directory, and invokes
it with the remaining args forwarded.

### CI safety

Discovery is automatic, but **execution of bundled code from a freshly cloned
overlay is not**. In non-interactive contexts (no TTY, or `CI=true` in the
environment), `canary skills run` refuses to invoke `cli:`/`entry:` skills
unless the caller passes `--allow-executable-skills`. This prevents a drive-by
`git pull` of a malicious overlay from silently executing code on the next CI
run. Markdown skills are unaffected — discovery and prose consumption work
normally.

## Security

- `cli:` paths must resolve **inside the skill directory** after symlink
  resolution. Paths that escape (`..`, absolute paths, symlinks that point
  outside the skill dir) are rejected at discovery time with a clear error. The
  skill is still listed, but `canary skills run` will fail.
- `entry:` is only honored when Canary is running inside a Python environment
  that already has the module on `sys.path`. Canary does not auto-install
  dependencies for entry skills.
- The bundled code's own runtime dependencies are the skill's responsibility to
  declare (`pyproject.toml`, `package.json`, etc.) and to install. Canary does
  not manage them.
- In CI contexts, executable skills require `--allow-executable-skills` as
  described above.

## Installation

Canary ships as a self-contained native binary via npm (no Python required) and
as a Python package for contributors:

```bash
# Native binary — recommended for end users
npm install -g canary-test-cli      # self-contained binary; no Python needed

```

> The Python distribution (`canary-test-ai`, installed via `pipx`) was
> discontinued at v6.0.0 when `agent/` was removed. `npm` is the only supported
> install path.

The `canary-mcp` console script ships with the npm package and is available on
`PATH` after install.

## Out of Scope

- Hot-reload of skills — discovery runs once per `canary skills` invocation.
- Remote skill registries — all discovery is filesystem-local.
- Cross-skill imports — each skill's bundled code is self-contained. A skill may
  not import from another skill's `scripts/` tree.
- Auto-installing skill runtime dependencies — `cli:` skills are responsible for
  declaring and installing their own deps via `pyproject.toml`, `package.json`,
  etc.

> **Note (version 1 → 2):** "Skill execution from the CLI" was previously listed
> as out of scope. Version 2 adds it via the `cli:` / `entry:` frontmatter
> fields described above, matching the Harness overlay pattern. Markdown-only
> skills behave identically to version 1 — the new fields are additive and
> optional.
>
> **Note (version 2 → 3):** Adds the global `~/.canary/skills/` discovery tier
> (available everywhere, including the Claude web extension), the `deploy_to`
> frontmatter field for `canary migrate --overlay` auto-deployment, and the
> updated `canary skills list` output showing all three tiers.
