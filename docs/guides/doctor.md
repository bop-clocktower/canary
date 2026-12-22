---
project: canary
created: 2026-07-17
---

# `canary doctor`

`canary doctor` answers one question: **is my Canary setup working, and if not,
what exactly do I fix?** It prints each check as pass/warn/fail with a one-line
remedy under every failure or warning, and exits non-zero when anything fails —
so it drops cleanly into a setup script or CI gate.

> **npm install required.** `doctor` ships in the npm package
> (`npm install -g canary-test-cli`). A pipx/Python install prints a pointer to
> the npm install instead — see [CLI Deprecation](../specs/cli-deprecation.md).

---

## Quick start

```bash
canary doctor                 # run every check
canary doctor --persona alpha # run only the checks tagged for a persona
canary doctor --json          # machine-readable report on stdout
```

Exit codes:

| Code | Meaning                                                                                       |
| ---- | --------------------------------------------------------------------------------------------- |
| `0`  | At least one check ran and none failed (warnings allowed). The summary names the denominator. |
| `1`  | At least one check failed.                                                                    |
| `3`  | **Abstained** — nothing was actually verified. See below.                                     |

Skipped and informational lines never count as failures, but they also never
count as passes. A run in which _every_ check was skipped (or which registered
no checks at all) has **abstained**, not passed: it exits `3` and says so.

```text
⚠ Abstained — verified zero items; this is not a pass. (2 skipped: smoke-test, api-reachable [command checks need consent — re-run 'canary overlay add <source>' (safe on an installed overlay: it re-asks consent, never re-clones)])
  Every registered check was skipped or informational, so doctor verified
  nothing. Grant command-check consent (re-run `canary overlay add <source>
  --yes`, which re-asks consent on an already-installed overlay without
  re-cloning) or install an overlay whose checks apply here, then re-run.
```

This is the no-silent-abstention doctrine (#508): doctor printed
`All checks passed.` over a fully-skipped run for weeks (#505), which is the
failure mode the exit-3 tier exists to end. A clean run now states its
denominator instead — `All 7 run check(s) passed (2 skipped: smoke-test, …)`.

The human report is one symbol per line, remedy indented under a failure. Its
layout is _loosely_ modeled on `harness doctor`, but the two are **not** a
shared contract and have diverged — see [`--json`](#--json) for the machine
format and how it differs from `harness doctor --json`.

```text
canary doctor

Engine
  ✓ CLI 5.9.0 (latest)
  ✓ Claude Code plugin 5.9.0 (marketplace 5.9.0)
  ✓ git present (git version 2.44.0)
  ✓ overlay "example-org-example-overlay": up to date as of 2026-10-20T14:02:11Z
  ! overlay "example-org-old-overlay": up to date as of 2026-09-21T12:00:00Z — last fetched 30 days ago, past the 7-day threshold
      → Fetch it: canary overlay update example-org-old-overlay (or git -C ~/.canary/overlays/example-org-old-overlay fetch to refresh without merging)
  ✓ overlay "example-org-example-overlay": no local changes
  ✓ project .canary/ config parses (1 file(s))
  ✓ MCP config is well-formed
  ✓ MCP server "canary-mcp" launches canary-mcp

Overlay: example-org-example-overlay
  ✓ skills-present: .canary/skills exists
  ✗ api-reachable: https://api.example.com unreachable
      → Check your network / VPN, or set the API base URL in .canary/company.json
  - smoke-test: skipped (command checks need consent — re-run 'canary overlay add <source>')

1 check(s) failed (1 skipped: overlay:example:smoke-test [command checks need consent])
```

| Symbol | Meaning                                                     |
| ------ | ----------------------------------------------------------- |
| `✓`    | pass                                                        |
| `!`    | warn: needs attention, never fails the run (remedy follows) |
| `✗`    | fail (a remedy line follows)                                |
| `-`    | skipped (e.g. a `command-succeeds` check without consent)   |
| `ℹ`    | informational (e.g. latest-version lookup was offline)      |

---

## The two tiers

### Tier 1 — engine checks (built in)

These run with no overlay present and need no configuration:

| Check                       | Passes when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | On failure                                                                                                                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `engine:version`            | Installed CLI matches the latest published version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Points at `npm install -g …@latest`. Offline → an `ℹ` line, never a failure.                                                                                                                                                                                 |
| `engine:plugin-version`     | Installed Claude Code plugin matches the `bop-clocktower` marketplace clone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Prints **both** update commands (see below). Skipped with no plugin install.                                                                                                                                                                                 |
| `engine:git`                | `git` is on `PATH`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Install git — `overlay add`/`update` need it.                                                                                                                                                                                                                |
| `overlay:<name>:present`    | The registered clone still exists on disk                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Re-add the overlay.                                                                                                                                                                                                                                          |
| `overlay:<name>:fresh`      | The clone is up to date with its last-known remote state, named with the last fetch time, and that fetch is no more than 7 days old                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Behind → fail: run `canary overlay update <name>`. Last fetch over 7 days old, or `unknown (never fetched)` → **warn** (exit stays 0): run `canary overlay update <name>` or `git -C <clone> fetch`. Pinned clones are exempt. Does **not** hit the network. |
| `overlay:<name>:clean`      | The clone has no local modifications                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Commit/stash, or remove and re-add.                                                                                                                                                                                                                          |
| `engine:overlay-conflicts`  | No two overlays ship the same skill name with equal precedence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Set a higher `precedence` on the overlay that should win, or run `canary overlay list --conflicts`. Skipped, naming the denominator, when no overlay is registered or they ship no skills (#2047).                                                           |
| `engine:core-overrides`     | No overlay, global or local skill takes a bundled skill's name (ADR 0055)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Undeclared → fail: add `overrides: <name>` to that skill's frontmatter, or rename it. A declared override is a warn that names it with its tier. Skipped when the bundled skill list cannot be read.                                                         |
| `engine:persona-overrides`  | No overlay's `.canary/personas.json` replaces a core persona (id matched case-insensitively) without `"overrides": true`, or moves the core fallback without `"overridesFallback": true` (#1976). No overlay persona files → pass, with the count                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Undeclared → warn, naming the overlay and the id (the engine keeps core). Declare it, or rename the persona. A `personas.json` that is not a JSON object → skipped as `cannot verify`, never a pass. Skipped when the core registry cannot be read.          |
| `engine:skill-requirements` | Every installed skill's declared `requires:` runtime tools are present (and new enough)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Install/upgrade the named tool. Info line when no installed skill declares requirements.                                                                                                                                                                     |
| `engine:project-config`     | `.canary/company.json` (and any `company.<env>.json`) parse as JSON                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Skipped when there is no project `.canary/`.                                                                                                                                                                                                                 |
| `engine:mcp`                | Project and home `.mcp.json` parse and every `mcpServers` entry has a `command` or a `url` (shape only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Skipped when no `.mcp.json` exists.                                                                                                                                                                                                                          |
| `engine:mcp-identity`       | A server named `canary` or `canary-mcp` in either `.mcp.json` launches canary-mcp, as one of: `canary-mcp` with no args; `npx [-y] -p canary-test-cli[@<version>] canary-mcp`; or `node <path>` / a `<path>` command that resolves (symlinks followed) to the `bin/canary-mcp.js` of the canary package running `doctor`. A package.json that only claims a canary name does not count. The entry must be pure stdio (no `url`, `httpUrl`, `serverUrl`, `headers`, or `type` other than `stdio`), and its `env` may set only `CANARY_NO_FLAVOR`, `CANARY_PERSONA`, `NO_COLOR` and `FORCE_COLOR` (every other `CANARY_*` key picks code, a path, an endpoint, a credential or a gate input). Other servers in the file, malformed or not, never hide the canary entry | Anything else → fail, naming the file and what it runs: point it at `{"command": "canary-mcp"}`, or rename the server. A file that is not valid JSON → skipped as `cannot verify` (an abstention, never a pass). Skipped when no such server is declared.    |

#### Updating the Claude Code plugin

Canary ships through **two independent streams**. `canary upgrade` moves the
CLI; it cannot move the plugin, because the plugin manager belongs to Claude
Code and is not drivable from a CLI process. So the plugin has to be updated by
hand, with **both** of these commands, in this order:

```text
/plugin marketplace update bop-clocktower
/plugin install canary@bop-clocktower
```

Running only the first is the trap: it refreshes the marketplace clone, prints a
success message, and leaves the cached plugin exactly where it was. Running only
the second reinstalls whatever version the (possibly stale) clone already holds.
`engine:plugin-version` compares the installed version against the clone and
prints both commands on failure for this reason.

### Tier 2 — overlay checks (data-driven)

Each tracked overlay may ship a `.canary/doctor.json` manifest describing extra
checks the engine runs on its behalf — `file-exists`, `url-reachable`, and
`command-succeeds`. See the [doctor.json schema reference](doctor-manifest.md)
for the manifest format.

A malformed or unreadable manifest degrades to a **single** failing check naming
the parse error and the manifest path. It never blocks the engine checks or any
other overlay's checks, and never crashes `doctor`.

---

## `--audience <tag>`

`--audience <tag>` (or `--audience=<tag>`) runs only the overlay checks whose
`audience` list contains `<tag>` (case-insensitive), **plus** every check that
has no `audience` field. With no flag, all checks run.

> **Not harness personas.** `--audience` is a canary-local **check-grouping**
> filter — an overlay tags its own doctor checks so a user can run a relevant
> subset. It is **unrelated** to harness's persona system (`run_persona` /
> `generate_persona_artifacts`, which generate agent artifacts). The flag was
> named `--persona` before v5.11; that name still works as a **legacy alias**,
> but `--audience` is canonical (issue #319). The manifest field is likewise
> `audience:` with `persona:` accepted as a legacy alias.

The engine ships **no audience vocabulary** — tags are free-form strings the
overlay owns. An overlay might tag some checks `alpha` and others `beta`; what
those mean is documented by that overlay, not by Canary.

If you pass an `--audience` value that **no** installed overlay declares,
`doctor` prints a hint listing the audience tags it actually found (discovered
from the overlays' manifests) so you can pick a valid one — rather than silently
running only the untagged checks and leaving you to guess why your filter
matched nothing. When no overlay defines any audiences at all, the hint says so
and tells you to drop the flag.

---

## Voice line and `--no-flavor`

When a check fails, the human report ends with one line in Black Canary's voice
under the summary:

```text
1 check(s) failed

Voice: Black Canary (garnish only; CANARY_NO_FLAVOR=1 hides it)
  "Something in your setup is broken. Fix it before you trust a run."
```

It is garnish
([ADR 0031](../knowledge/decisions/0031-voice-never-touches-machine-output.md)):
a passing or abstained run gets none, `--json` never contains it, and the exit
code is the same with it on or off. `CANARY_NO_FLAVOR=1`, `NO_FLAVOR=1` or
`--no-flavor` removes it.

## `--json`

`--json` emits a single machine-readable JSON object on stdout instead of the
human report; nothing else is written, so the whole stream parses as one object.
The exit code is unchanged (0 = passed, 1 = a check failed, 3 = abstained), so
`--json` drops into a CI step that both parses the result and gates on the code.

```jsonc
{
  "version": 1, // contract version — bumps on a breaking change
  "checks": [
    {
      "id": "engine:git", // stable check id
      "status": "pass", // pass | warn | fail | skip | info
      "label": "git present (git version 2.44.0)",
      "group": "Engine", // section: "Engine" or "Overlay: <name>"
      "remedy": "Install git — …", // present only when the check did not pass
    },
  ],
  "allPassed": true, // false whenever a check failed OR the run abstained
  "warnings": [], // non-fatal advisories, e.g. an unknown --persona
  "checked": 7, // the denominator: checks that produced a verdict (pass + warn + fail)
  "skipped": [
    { "name": "smoke-test", "reason": "command checks need consent" },
  ],
  "abstained": false, // true when checked === 0 — an absent result, not a green
}
```

`checked`, `skipped`, and `abstained` are additive (#508). A consumer that gates
on `allPassed` alone is already correct — it is `false` on an abstained run —
but `abstained` lets you tell "nothing verified" apart from "something failed"
without reading the exit code.

**This is a canary-owned contract, not `harness doctor --json`.** Only the
top-level `allPassed` boolean intentionally matches harness's shape. The
per-check fields (`id` / `label` / `remedy` / `group`) and the `skip` status
tier are canary's own — harness uses `name` / `message` / `fix`. Both have a
`warn` tier; canary's (added for #1324) counts toward `checked`, carries a
`remedy`, and leaves `allPassed` true and the exit code 0. Do not build a parser
that assumes the two are interchangeable; branch on `version` if you consume
both.

---

## Consent and `command-succeeds`

`command-succeeds` is the only check type that executes a command from a cloned
repository, so it runs **only with recorded consent**. When you
`canary overlay add` an overlay whose manifest contains `command-succeeds`
checks, `add` prints the command list and the clone's commit and asks you to
confirm. Your decision is stored in `overlays.json` together with the command
set and the clone's full `HEAD` commit: **consent covers these commands at this
commit**.

- **Consent granted** → `doctor` runs those commands (in the clone directory,
  under a timeout, no shell) while the clone is still at the approved commit.
- **Consent absent or declined** → each `command-succeeds` check is reported as
  **skipped** (`-`), not failed, and **all other check types still run**.
- **The command set later changes** (via `canary overlay update`) → consent is
  treated as _not granted_ until you re-confirm, so a changed command can never
  run under stale consent.
- **The overlay moves to a new commit** (any `canary overlay update` that moves
  `HEAD`) → consent is also treated as _not granted_, even when the argv is
  unchanged. A command such as `node scripts/check.js` runs whatever file the
  clone holds, so consent given for the old file never covers the new one
  (#2029). `overlay update` says so, and each check is skipped with the reason:
  `the overlay moved from <old> to <new> since you approved its commands`.
  Expect one extra confirmation per update that brings new commits.
- **The clone's commit cannot be read** (not a git repository, or git missing) →
  consent is not granted (`cannot verify the overlay's commit`). Canary never
  falls back to consent on the command list alone.
- **Consent recorded before #2029** carries no commit, so it is asked for once
  more (`these commands were approved before consent was tied to a commit`).
  This is a one-time re-prompt per overlay.

**To grant, revoke, or re-confirm consent on an overlay you already have, run
the same `canary overlay add <source>` again.** On an already-registered overlay
this is a consent-only operation: it re-asks, records your new answer, and
**never re-clones or duplicates the entry** — add `--yes` to grant
non-interactively in CI. Before #505 this was a dead end: `add` returned early
for a registered overlay without ever reaching the prompt, so the remedy
`doctor` printed could not be carried out, and removing the overlay and adding
it back was the only way through.

Every check runs under a bounded timeout; a `url-reachable` or
`command-succeeds` check that hangs fails its own line at the timeout without
delaying the rest.

---

## See also

- [Tracked Overlays Guide](tracked-overlays.md) — adding and updating overlays,
  and where consent is recorded.
- [doctor.json schema reference](doctor-manifest.md) — authoring an overlay's
  check manifest.
