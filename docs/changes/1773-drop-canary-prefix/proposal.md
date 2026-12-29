# Drop the canary- prefix from plugin slash commands

**Issue:** #1773 · **Decision:** owner chose option A (folder rename, keep
`name:` as alias) on 2026-12-11, with a phased removal of the old form ·
**Keywords:** skills, plugin, slash-commands, alias, deprecation,
agents/skills/claude-code

## Overview

The plugin listed every skill as `/canary:canary-ivy`: the plugin namespace plus
a folder name that repeated it. Claude Code takes the **folder** name as the
primary slash name and adds the frontmatter `name:` as an alias (tested in #1773
on Claude Code 2.1.332). So renaming the folders changes what users see, and
keeping `name:` keeps the old form working.

Goal: `/canary:ivy` everywhere now, then retire `/canary:canary-ivy` on a
published schedule rather than leaving two names forever.

Out of scope (unchanged by every phase): the `canary-*` agents, the `canary-mcp`
server, npm bins, CLI error prefixes (`canary-cry: error:`), test file names,
and the Gemini/Codex command names under `harness/`.

## Phases

```text
 P0  v11.0.0                     P1  next minor (12.y)          P2  v13.0.0 (major)            P3  v14.0.0
 ───────────────────────────     ─────────────────────────      ─────────────────────────      ──────────────────
 folder  ivy/                    folder  ivy/                   folder  ivy/                   folder  ivy/
 name:   canary-ivy              name:   canary-ivy             name:   ivy                    name:   ivy
 slash   /canary:ivy  ✓          slash   /canary:ivy  ✓         slash   /canary:ivy  ✓         slash   /canary:ivy
         /canary:canary-ivy ⚠            /canary:canary-ivy ⚠           /canary:canary-ivy ✗
 CLI     skills run canary-ivy ✓ CLI     skills run ivy ✓ (new) CLI     skills run ivy ✓           CLI     ivy only
                                         canary-ivy ✓                   canary-ivy ⚠ stderr warn
 ⚠ = deprecated, still works     docs say /canary:ivy only      breaking: CHANGELOG Removed    drop CLI alias
```

| Phase | Ships in   | Change                                                                                                                                                     | Why this order                                                                                                    |
| ----- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P0    | v11.0.0    | Folders renamed; `name: canary-<x>` kept. CHANGELOG marks `/canary:canary-<x>` **Deprecated**.                                                             | Non-breaking: every old invocation still resolves.                                                                |
| P1    | next minor | `SkillRegistry` accepts the bare name as an alias of `canary-<x>` (`canary skills run ivy`). User-facing docs and examples use `/canary:<x>` only.         | The CLI keys on `name:`, so it must learn the bare name **before** P2 flips `name:`, or P2 breaks the CLI too.    |
| P2    | v13.0.0    | `name:` becomes the bare name, so Claude Code drops the `/canary:canary-<x>` alias. The CLI still accepts `canary-<x>` with a one-line stderr deprecation. | Removing a user-visible name is breaking, so it waits for a major. At least one minor of notice comes first (P0). |
| P3    | v14.0.0    | The CLI stops accepting `canary-<x>`.                                                                                                                      | Scripts and CI calling the CLI get a full major of warnings before they break.                                    |

**Rescheduled 2026-12-23.** P0 was planned for a 10.x minor, with the removal in
v11.0.0. Other breaking changes made the next release 11.0.0, so P0 ships there
and P2 and P3 each move one major later. Removing the old form in 11.0.0 would
have given nobody a release of notice.

**Rescheduled 2026-12-28.** Breaking changes made the next release 12.0.0 before
P1 shipped. P2 needs P1 first, or it breaks the CLI, so P2 moves to v13.0.0 and
P3 to v14.0.0.

## Decisions made

| #   | Decision                                                           | Rationale                                                                                                                                    |
| --- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Option A: rename folders, keep `name:`                             | Owner decision. Folder sets the slash name; `name:` alias keeps P0 non-breaking.                                                             |
| D2  | All 43 skills, internal ones included                              | One consistent rule (`name == canary-<folder>`), enforced by `ts/test/discovery-tree-integrity.test.ts`.                                     |
| D3  | Code that maps a skill name to its folder strips the prefix inline | Two call sites (`ts/src/core/gen-data/self-check.ts`, `scripts/rehearse.mjs`). A shared helper would cross package boundaries for one regex. |
| D4  | Historical CHANGELOG entries keep their old paths                  | They describe past state, same rule as #1217.                                                                                                |

## Verification

- Suites: `ts/` 8617 passed (the only failures are 3 timing-bound
  `install-siren` cases, which fail on `main` too: #1859), `agents/skills/` 4476
  passed.
- Ratchets measured on a clean checkout against the merge base: entropy 100 →
  100 (+0), docs 196/588 → 196/588.
- **Not verified here:** what the interactive `/` menu shows after install, and
  whether typing `/canary:canary-ivy` still resolves through the alias. Both
  need a reinstalled plugin.
