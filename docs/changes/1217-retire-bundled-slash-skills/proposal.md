# Retire the bundled flat slash-command skills

**Issue:** #1217 · **Decision:** owner chose A (real deprecation) in
fleet-command run fc1201 · **Keywords:** skill-registry, bundled-skills,
slash-commands, skills-list, deprecation, agents/skills

## Overview

`agents/skills/canary:generate.md`, `canary:init.md` and `canary:migrate.md` are
flat slash-command files. The Claude Code plugin does not load them (the
manifest and the `commands/` scan skip them), but the canary CLI does:
`SkillRegistry.bundledSlashSkills()` (`ts/src/core/skill-registry.ts:277`) reads
every flat `agents/skills/*.md` except `README.md`, and it is the first source
in `SkillRegistry.discover()` (`ts/src/core/skill-registry.ts:193`). So
`canary skills list` shows three names that no plugin surface backs, and
`canary skills run` can resolve them.

Goal: remove the three files and the code path that reads them, so
`canary skills list`, `canary skills run` and `SkillRegistry.find()` stop
surfacing `/canary:generate`, `/canary:init` and `/canary:migrate`.

Out of scope: adding a `/canary-generate` command (F3=a: no follow-up issue),
AGENTS.md and `docs/roadmap.md` (other PRs own them).

## Decisions made

| #   | Decision                                                        | Rationale                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | A: real deprecation (over B partial, C re-scope)                | Owner decision recorded on #1217 (fc1201).                                                                                                                                                                                                           |
| D2  | **Retire** `bundledSlashSkills()` rather than narrow it by name | After the deletion the only flat `.md` left in `agents/skills/` is `README.md`, which the method already skips. A name filter would guard nothing and keep a dead tier alive. Retiring it also removes `parseFlat` and `isFile`, which only it used. |
| D3  | Keep `discover()` source order otherwise unchanged              | bundled-harness, then overlay, global, local, exactly as today minus the first loop.                                                                                                                                                                 |
| D4  | CHANGELOG `Removed` entry, no follow-up issue (F3=a)            | Points users at the `canary-generate-test` skill for test generation, and `commands/canary-init.md` / `commands/canary-migrate.md` for the other two.                                                                                                |

## Technical design

- Delete the three `agents/skills/canary:*.md` files.
- In `SkillRegistry`: remove the `bundledSlashSkills()` loop from `discover()`,
  delete `bundledSlashSkills()`, `parseFlat()` and `isFile()`, and drop any
  import left unused (`extname` if nothing else uses it). No new exports.
- The bundled-harness loop keeps its `setdefault` semantics; with no earlier
  source it now behaves as a plain insert.

## Integration points

- **Entry points:** `canary skills list`, `canary skills run`,
  `SkillRegistry.discover()` / `find()`. No new entry point.
- **Registrations required:** none. No new module, so no `entropy.entryPoints`
  change.
- **Documentation updates:** `docs/specs/skill-discovery.md` (Bundled Skills
  table, precedence rule 5, example `canary skills list` output);
  `docs/specs/oracle-plugin.md` (stale claims that the `/canary:*` skills are
  active); `agents/skills/README.md` if it lists them; CHANGELOG `Unreleased`.
  AGENTS.md is not edited here; any stale line is reported as a follow-up in the
  PR body.
- **Architectural decisions:** none (small change).
- **Knowledge impact:** none.

## Success criteria

1. When `SkillRegistry.discover()` runs over the real bundled dir, the result
   shall not contain `canary:generate`, `canary:init` or `canary:migrate`.
2. When an injected `agents/skills` dir contains a flat `*.md` file, discovery
   shall not list it (the flat tier is gone).
3. When `canary skills list` runs, its output shall not contain `/canary:`.
4. When `canary skills run canary:init` runs, it shall fail as an unknown skill
   rather than resolve one.
5. A nested `claude-code/<name>/SKILL.md` skill is still discovered as
   `bundled`.
6. Build, typecheck, format:check and test pass from `ts/`, and the CI ratchets
   (dead-export, perf, arch, entropy, blackhawk-strict) stay green.

## Implementation order

1. Failing tests (registry + CLI) that pin criteria 1–5.
2. Delete the files and retire the registry tier.
3. Docs and CHANGELOG.
