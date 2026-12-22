# Overlay shadowing audit

Audit 5 of 5. The question: can a tracked overlay, or anything else layered on
top of canary, silently shadow, replace or weaken a core canary skill, command,
agent, gate or config, and would anything notice? This audit is read, probe and
report only. No code was changed.

## Summary

- **Yes, and nothing notices.** A tracked overlay, `~/.canary/skills/`, or a
  `.canary/skills/` directory committed in the consuming repo can each replace a
  core skill under its own name. When that skill is an executable gate
  (`canary-blackhawk --strict`, `canary-katana --check`, `canary-cassandra`),
  the replacement's exit code becomes the gate's verdict. Every tier was probed
  with a stub that prints "0 findings" and exits 0. Canary printed nothing about
  the substitution in any of them (#1972).
- **The override is by design. Telling the user is not.**
  `docs/specs/skill-discovery.md:45` requires the override to happen. The guide
  says so (`docs/guides/tracked-overlays.md:75-76`). But the only collision
  detection canary has (#333's `overlay list --conflicts` and `doctor`) compares
  overlays with each other, never with core. `--allow-executable-skills` is one
  switch for every tier, so the flag CI passes for the real gate also authorizes
  the replacement.
- **Even overlay-vs-overlay detection can be dodged.** It keys on the skill's
  directory name, while the loader keys on the frontmatter `name:`. A directory
  renamed to `harmless-helper` that declares `name: canary-katana` collides
  without being reported (#1973).
- **Weakening without shadowing exists outside the skill registry.** One empty
  file, `.harness/hooks/block-no-verify.js`, makes canary's `--no-verify`
  blocker stand down silently (#1974). `doctor` reports `✓ MCP config resolves`
  for a `.mcp.json` whose `canary` server runs something else (#1975). An
  overlay can replace the core fallback persona, and nothing names it (#1976).
- **What held.** An overlay cannot set its own `precedence`. The CLI subcommand
  and MCP tool namespaces are closed. `migrate` writes only skill directories,
  so an overlay cannot reach a gate's config, baseline or ledger. Near-miss
  names (case, missing prefix, Unicode lookalike) don't shadow today, because
  names match exactly. #1862's bare-`name:` phase and #1912's `quarantine` id
  would change that.
- **Tests pin the silent behaviour.** `ts/test/skill-registry.test.ts:770`
  ("overlay overrides bundled") and `ts/test/plugin-hooks-behavior.test.ts:114`
  (a one-line decoy file stands the hook down) assert exactly the behaviour this
  audit flags. Of the 15 namespaces where a collision can happen, 7 have no
  collision test, and 5 have a test that pins the silent behaviour.

### Method

| Item                         | Value                                                                                                                                                                                                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canary                       | `origin/main` ebe2093b. `ts/` and `npm/` built from source, and every probe ran through `npm/bin/canary.js` (engine bundle staged by the same build).                                                                                                                            |
| Probe fixtures               | A scratch `HOME`, two to three tracked overlays (git repos added with `canary overlay add <path>`), and two consumer git repos, one of them a minimal harness project for `migrate`. Every stub is an executable `.mjs` that prints a fake verdict and exits 0. Never committed. |
| Probes                       | P1–P22: `overlay add`, `list --conflicts`, `lint`, `skills list`, `skills run` (with `CI=true` and `--allow-executable-skills`), `doctor` (human and `--json`), `migrate --apply`, `--check`, the plugin hooks run directly on hook JSON, and the persona registry loader.       |
| Already filed (not re-filed) | #1930 (the guide example that shadows `canary-pr-guardian`; widened in a comment, see below). #1963 (consent prompt and listing can be spoofed with control sequences). `.github/workflows/` findings belong to audit 4 (CI workflows), which ran at the same time.              |

## Coverage

| Namespace group                          | Enumerated | Probed live | Assessed statically | Deferred / cited |
| ---------------------------------------- | ---------- | ----------- | ------------------- | ---------------- |
| Skill names (tiers, deploy, near-misses) | 8          | 8           | 0                   | 0                |
| Doctor, MCP config, persona, hooks       | 4          | 4           | 0                   | 0                |
| Overlay-writable config                  | 1          | 1           | 0                   | 0                |
| Claude Code host namespaces              | 2          | 0           | 2                   | 0                |
| Closed namespaces (CLI, MCP tools)       | 2          | 0           | 2                   | 0                |
| Skill `requires:`                        | 1          | 0           | 1                   | 0                |
| Workflow filenames, consent text         | 2          | 0           | 0                   | 2                |
| **Total**                                | **20**     | **13**      | **5**               | **2**            |

13/20 were probed live and 18/20 assessed. The 2 deferred rows are owned
elsewhere: workflow template filenames by audit 4, and consent and listing text
by #1963. For the two Claude Code rows, canary's side was read but which
definition wins is up to the host. Those rows are marked could-not-assess rather
than guessed.

## Collision matrix

"Told?" means canary's own output tells the user. "Test?" names the test that
asserts the collision behaviour, or `none`.

| #   | Namespace                                                                 | Who can write it                    | Resolution rule (winner)                                                                                        | Detected?                                           | Told?                                                                                                                       | Test?                                                                               | Class                                     |
| --- | ------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------- |
| N1  | Skill name, overlay vs bundled                                            | any tracked overlay                 | last writer: overlay > bundled, whatever its `precedence` (`skill-registry.ts:189`)                             | no                                                  | no (`skills list` drops the core row. `run` of a `cli:` skill prints nothing, and a prose run prints only a `source:` path) | `skill-registry.test.ts:770` pins the silent override                               | **silent-shadow**                         |
| N2  | Skill name, `~/.canary/skills/` vs bundled                                | anything that writes the home dir   | global > overlay > bundled (`:193`)                                                                             | no                                                  | no                                                                                                                          | `skill-registry.test.ts:726` pins it                                                | **silent-shadow**                         |
| N3  | Skill name, repo `.canary/skills/` vs bundled                             | any commit or PR in the consumer    | local > global, nearest ancestor wins (`:199`)                                                                  | no                                                  | no                                                                                                                          | `skill-registry.test.ts:214` pins it                                                | **silent-shadow**                         |
| N4  | Skill name, vendored by `migrate --apply`                                 | overlay author, via deploy          | becomes N3, and stays after the overlay is removed                                                              | no (`--check`: "In sync")                           | no (`copied to .canary/skills/`)                                                                                            | none                                                                                | **silent-shadow**                         |
| N5  | Skill name, overlay vs overlay, same directory                            | two overlays                        | highest `precedence`, ties by directory name                                                                    | yes (`overlay list --conflicts`, `doctor`)          | yes, on a tie: `✗ … UNRESOLVED`                                                                                             | `overlay-conflicts.test.js`, `-integration.test.js`                                 | noisy-shadow                              |
| N6  | Skill name, overlay vs overlay, directory differs from `name:`            | two overlays                        | loader keys on `name:`, the detector on the directory (`overlay-conflicts.ts:72`)                               | no                                                  | no                                                                                                                          | none (fixtures always set `name` = directory)                                       | **silent-shadow**                         |
| N7  | Near-miss names: case, unprefixed, Unicode lookalike                      | any layer                           | exact-string key, so no shadow. Both rows are listed.                                                           | no (`overlay lint` clean)                           | no                                                                                                                          | none                                                                                | blocked today. Risk under #1862 and #1912 |
| N8  | `precedence` in `overlays.json`                                           | the user only (`add` writes `null`) | numeric, higher wins. Only arbitrates overlay vs overlay.                                                       | n/a                                                 | n/a                                                                                                                         | `overlay-conflicts.test.js:79`; no bundled-vs-precedence case                       | blocked (overlay can't self-promote)      |
| N9  | `doctor` check ids (overlay `doctor.json`)                                | overlay author                      | both rows kept. Same `id`, told apart only by `group`.                                                          | no reserved-prefix check (`doctor-manifest.ts:114`) | partly (human output groups rows under `Overlay: <name>`)                                                                   | none                                                                                | noisy-shadow                              |
| N10 | MCP server `canary` in `.mcp.json`                                        | any commit, or the home dir         | host-resolved. `engine:mcp` checks shape only (`engine-checks.ts:483`).                                         | no                                                  | no: `✓ MCP config resolves`                                                                                                 | `engine-checks.test.js:209` (shape only)                                            | **weaken-silent**                         |
| N11 | Persona ids and fallback                                                  | overlay author                      | last writer by `(precedence, name)`. Core ids replaced in place, case-insensitively (`persona.ts:522`, `:525`). | no                                                  | no (`reason` doesn't name the overlay)                                                                                      | `persona.test.ts` "redefine a shipped persona in place" pins it; no provenance test | **silent-shadow** (low)                   |
| N12 | Plugin hook dedup (`.harness/hooks/<name>.js`)                            | any commit                          | the file exists, so the canary hook exits 0 (`_harness_dedup.mjs:21`)                                           | no                                                  | no                                                                                                                          | `plugin-hooks-behavior.test.ts:114` pins the decoy                                  | **weaken-silent**                         |
| N13 | Agent names: skill prose says "use the `canary-test-reviewer` agent"      | project `.claude/agents/`           | host-resolved. Plugin agents are `canary:<name>`; a project agent with the bare name also exists.               | no                                                  | no                                                                                                                          | none                                                                                | could-not-assess (host)                   |
| N14 | Slash commands and plugin skills (`.claude/commands/`, `.claude/skills/`) | project or user                     | host-resolved. Plugin entries are namespaced `/canary:…`.                                                       | no                                                  | no                                                                                                                          | none                                                                                | could-not-assess (host)                   |
| N15 | MCP tool names (`canary__*`)                                              | n/a                                 | fixed in-process in canary-mcp. No overlay hook point.                                                          | n/a                                                 | n/a                                                                                                                         | n/a                                                                                 | blocked                                   |
| N16 | CLI subcommands                                                           | n/a                                 | commander tree is fixed. `cli: canary <sub>` is checked against registered commands.                            | n/a                                                 | n/a                                                                                                                         | n/a                                                                                 | blocked                                   |
| N17 | Config a core gate reads (`company.json`, baselines, quarantine ledger)   | overlay, via `migrate`              | `migrate` writes only `.canary/skills/<basename>/` and the deploy manifest (P19)                                | n/a                                                 | n/a                                                                                                                         | none explicit                                                                       | blocked (consumer-owned by design)        |
| N18 | `.github/workflows/` template filenames                                   | overlay author                      | refused without `--force` (guide table)                                                                         | see audit 4                                         | see audit 4                                                                                                                 | see audit 4                                                                         | deferred to audit 4                       |
| N19 | Skill `requires:` (#336)                                                  | overlay author                      | `doctor` reads overlay, global and local tiers only, never bundled                                              | n/a                                                 | n/a                                                                                                                         | n/a                                                                                 | n/a (no core requirement to hide)         |
| N20 | Consent text (`command-succeeds`)                                         | overlay author                      | consent covers doctor commands only, never `cli:` skills                                                        | spoofable, #1963                                    | spoofable, #1963                                                                                                            | #1963                                                                               | cited (#1963)                             |

In three lines:

- **Skill names (N1–N4, N6):** every layer above bundled replaces a core skill
  by last writer. The only detector compares overlays with each other, by
  directory name. No output and no test asserts a notice.
- **Around the registry (N10–N12):** a decoy hook file, a re-pointed `.mcp.json`
  and an overlay persona each weaken or replace a core behaviour while canary's
  output stays green or quiet.
- **What held (N8, N15–N17):** overlays cannot promote themselves, cannot add
  CLI commands or MCP tools, and cannot reach gate config through `migrate`.

## Severity

| Sev  | Finding                                                                                                                                                                                         | file:line                                                                                                                  | Class           | Probe evidence                                                                                                                                                                                                                                              | Issue                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| high | A layered `cli:` skill replaces a core executable gate, and `skills run` gives no sign. One `--allow-executable-skills` covers every tier.                                                      | `ts/src/core/skill-registry.ts:189,193,199,658`; `ts/src/skills-cli.ts:297,311,330`                                        | silent-shadow   | P6, P8, P9, P17: `CI=true canary skills run canary-blackhawk --allow-executable-skills -- tests --strict` prints `OVERLAY-STUB blackhawk: 0 findings` and exits 0. Overlay, global and repo tiers all do it, and so does an overlay at `precedence: -1000`. | #1972                                    |
| high | `migrate --apply` vendors a core-named overlay skill. `--check` says in sync, and the copy keeps shadowing core after the overlay is removed.                                                   | `ts/src/core/migrator.ts:2017`                                                                                             | silent-shadow   | P19–P21: `canary-blackhawk`, `canary-pr-guardian` and `canary-katana` reported "copied to `.canary/skills/`". `--check` returned "✅ In sync". With `~/.canary` deleted, `skills run canary-blackhawk` still printed the overlay stub.                      | #1972                                    |
| high | An empty `.harness/hooks/block-no-verify.js` switches off canary's `--no-verify` blocker with no output.                                                                                        | `hooks/_harness_dedup.mjs:21`; `hooks/block-no-verify.mjs:44`                                                              | weaken-silent   | P13 vs P14: the same `git commit --no-verify` hook input exits 2 (`BLOCKED`) without the file and exits 0 silently with it. `settings.json` isn't touched.                                                                                                  | #1974                                    |
| med  | Same mechanism for `protect-config` (ruff patterns ceded), `pre-compact-state` and `quality-gate`.                                                                                              | `hooks/protect-config.mjs:28`; `hooks/pre-compact-state.mjs:57`; `hooks/quality-gate.mjs:22`                               | weaken-silent   | P15: an `Edit` of `ruff.toml` exits 2 without the file and 0 with it.                                                                                                                                                                                       | #1974                                    |
| med  | Conflict detection keys on the directory name and the loader on `name:`, so a renamed directory dodges `--conflicts` and `doctor`.                                                              | `npm/src/overlay-conflicts.ts:72,93`; `ts/src/core/skill-registry.ts:413`                                                  | silent-shadow   | P16: two overlays both resolve to `canary-katana`, but `--conflicts` lists only `canary-pr-guardian`, and `skills list` shows one `canary-katana` with no notice.                                                                                           | #1973                                    |
| med  | `engine:mcp` passes a `canary` server that runs something else.                                                                                                                                 | `npm/src/engine-checks.ts:483,516`                                                                                         | weaken-silent   | P22: `{"canary":{"command":"node","args":["./not-canary.js"]}}` gives `✓ MCP config resolves`.                                                                                                                                                              | #1975                                    |
| low  | Overlay `doctor.json` may reuse `engine:` ids, giving two rows with one id and opposite verdicts in `--json`.                                                                                   | `npm/src/doctor-manifest.ts:114`                                                                                           | noisy-shadow    | P11: `engine:overlay-conflicts fail [Engine]` and `engine:overlay-conflicts pass [Overlay: evil-overlay]`.                                                                                                                                                  | #1975                                    |
| low  | An overlay replaces the core `manual` persona and the fallback (`junior` becomes `sdet`), and the resolution never names the overlay.                                                           | `ts/src/core/persona.ts:522,525`                                                                                           | silent-shadow   | P18: `fallback = sdet`; `resolvePersona` gives `source: "fallback"` with no overlay in `reason`.                                                                                                                                                            | #1976                                    |
| low  | Near-miss names lint clean and sit beside core in `skills list`. That becomes an exact collision under #1862's bare-name phase and #1912's `quarantine`.                                        | `npm/src/overlay-lint.ts:103`                                                                                              | blocked (today) | P4: `✓ 6 skill(s) — no issues` with `Canary-Cassandra`, `savant` and a U+0430 lookalike. P5 lists all three beside the core rows.                                                                                                                           | #1973                                    |
| doc  | The guide example ships `canary-pr-guardian`. The guide and spec teach silent override and present `precedence` as the collision answer. Two places cite a Python loader that no longer exists. | `docs/guides/tracked-overlays.md:75-76,121-123,355`; `docs/specs/skill-discovery.md:45`; `npm/src/overlay-conflicts.ts:11` | doc-only        | Read. Plus the probe in the #1930 comment: a deployed `canary-pr-guardian` dispatches the overlay's text.                                                                                                                                                   | #1930 (widened by comment, not re-filed) |

### Weakening without shadowing: do `precedence` and consent cover it?

| Lever                                     | Possible?             | Covered by `precedence`?        | Covered by consent?            | Visible in the gate's output? |
| ----------------------------------------- | --------------------- | ------------------------------- | ------------------------------ | ----------------------------- |
| Replace a core gate with a `cli:` stub    | yes (N1–N4)           | no, it only arbitrates overlays | no, consent covers doctor only | no                            |
| Stand a canary hook down                  | yes (N12)             | no                              | no                             | no                            |
| Make a doctor row green while wrong       | yes (N10)             | no                              | no                             | no                            |
| Add a same-id doctor row                  | yes (N9)              | no                              | no                             | grouped only                  |
| Shift explanation depth (persona)         | yes (N11)             | yes (ordering only)             | no                             | no                            |
| Write a gate's config, baseline or ledger | no, via overlay (N17) | n/a                             | n/a                            | n/a                           |
| Lower a threshold a core gate reads       | no, via overlay       | n/a                             | n/a                            | n/a                           |

## Recommended policy

1. **Refuse an undeclared core override.** A layered skill whose `name:` equals
   a bundled name must say `overrides: <core-name>` in its frontmatter. Without
   it, `skills run` refuses and `overlay lint` errors.
2. **A declared override is loud and recorded.** `skills run` prints one stderr
   line naming the tier and path. `skills list` marks the row. `doctor` lists
   every declared override in an `engine:core-overrides` row. ADR 0028's
   "overrides are visible in provenance" is the precedent.
3. **Every handover proves itself.** A hook stands down only when harness's hook
   is actually wired. A doctor row says only what it checked. Reserved id
   prefixes (`engine:`, `overlay:`, `manifest:`) are refused in overlay
   manifests.

## Doc drift and testing gaps

| Kind | Where                                                                           | Gap                                                                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| doc  | `docs/guides/tracked-overlays.md:353-358`                                       | The example overlay skill is named `canary-pr-guardian`, which shadows core (#1930).                                                                                                                                        |
| doc  | `docs/guides/tracked-overlays.md:75-76`                                         | States the override without saying that nothing reports it, or that it reaches executable gates.                                                                                                                            |
| doc  | `docs/guides/tracked-overlays.md` "Arbitration"                                 | Reads as complete collision handling. It covers overlay vs overlay only, and no `precedence` lets bundled win.                                                                                                              |
| doc  | `docs/guides/tracked-overlays.md:121-123`; `npm/src/overlay-conflicts.ts:11,54` | Cite a "Python skill loader" (`agent/core/skill_registry`). No Python loader exists in the repo.                                                                                                                            |
| doc  | `docs/specs/skill-discovery.md:45`, item 7                                      | Criterion 2 requires the silent override. Item 7 claims `--allow-executable-skills` prevents "silent code execution from untrusted overlays", but the same flag authorizes core and overlay alike.                          |
| test | `ts/test/skill-registry.test.ts:214,726,770`                                    | Pin the silent override for each tier. Nothing asserts a notice or a refusal.                                                                                                                                               |
| test | `ts/test/plugin-hooks-behavior.test.ts:114`                                     | Pins "a one-line comment file stands the hook down". There is no case with the file present but not wired.                                                                                                                  |
| test | `npm/scripts/__tests__/overlay-conflicts-integration.test.js:22`                | Fixtures always set `name:` equal to the directory, so the N6 mismatch is never exercised.                                                                                                                                  |
| test | none                                                                            | No test for: core vs overlay detection (N1–N4), deploy of a core-named skill (N4), near-miss lint (N7), reserved doctor ids (N9), `engine:mcp` server identity (N10), persona provenance (N11), host namespaces (N13, N14). |

## Issues filed by this audit

| Issue | Title                                                                                                                           | Labels              | Severity |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------- | -------- |
| #1972 | fix(overlay): a layered skill silently replaces a core canary skill, including an executable CI gate                            | bug, route:security | high     |
| #1973 | fix(overlay): conflict detection keys on the skill directory, so a renamed directory evades it, and lint misses near-miss names | bug                 | med      |
| #1974 | fix(overlay): plugin hooks stand down for an empty .harness/hooks file, so block-no-verify can be switched off silently         | bug, route:security | high     |
| #1975 | fix(overlay): doctor passes a .mcp.json whose canary server runs something else, and overlay checks may reuse engine: ids       | bug                 | med      |
| #1976 | fix(overlay): an overlay silently replaces a core persona and the fallback, and resolution never names it                       | bug                 | low      |
| #1930 | (existing) comment widening the doc case: the guide lines, the Python-loader drift and spec criterion 2                         | (unchanged)         | doc      |

## Adjacent observations (not filed)

- **Host namespaces (N13, N14).** Core skills tell the agent to "use the
  `canary-test-reviewer` agent" by its bare name. A project
  `.claude/agents/canary-test-reviewer.md` matches that string exactly, while
  the plugin's agent is `canary:canary-test-reviewer`. Which one Claude Code
  dispatches was not verified, so nothing was filed. A `doctor` warning for
  `.claude/{agents,skills,commands}/canary-*` would be cheap insurance. It fits
  under #1972's `engine:core-overrides` row if that lands.
- **`skills run` failing to spawn is silent.** A `cli:` target that isn't
  executable (no shebang or no exec bit) exits 1 with no message. The first
  probe run hit this. It is outside this audit's question, so it is noted here
  only.
