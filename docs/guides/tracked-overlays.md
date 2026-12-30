---
project: canary
created: 2026-07-16
---

# Tracked Overlays Guide

An **overlay** is a git repository of Canary skills (and, later, other project
assets) that a downstream team maintains and publishes for its users. Instead of
hand-copying skill directories into `~/.canary/skills/`, you add the overlay
once and Canary tracks it as a git clone you can update and inspect.

> **npm install required.** The `overlay` command group ships in the npm package
> (`npm install -g canary-test-cli`). A pipx/Python install prints a pointer to
> the npm install instead — see [CLI Deprecation](../specs/cli-deprecation.md).

---

## Quick start

```bash
# Add an overlay (clones it into ~/.canary/overlays/)
canary overlay add github:example-org/example-overlay

# See what you have and whether it is current
canary overlay list

# Its skills now appear in every session
canary skills list
```

No API key is needed — all LLM work runs through your agent session.

---

## Commands

| Command                                     | What it does                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary overlay add <source> [--ref <tag>]` | Clone `<source>` into `~/.canary/overlays/<owner>-<repo>/` and register it. `--ref` pins a tag or branch. Idempotent — re-adding is a no-op with a hint to `update`.                                                                                                                               |
| `canary overlay list`                       | Name, source, ref, freshness, and skill count for each overlay. Does **not** hit the network, so freshness is only as current as the last fetch and says so: `up to date as of <last fetch time>` (UTC), `N commits behind`, or `unknown (never fetched)`. Run `canary overlay update` to refresh. |
| `canary overlay lint <name\|path> [--json]` | Validate an overlay against the authoring contract (frontmatter floor, `deploy_to` targets, `cli:` paths, `doctor.json`). Exits non-zero on any error. See below.                                                                                                                                  |
| `canary overlay update [name]`              | Fast-forward the clone (`git pull --ff-only`, or fetch + checkout when pinned). No name updates all. Refuses on local modifications or a non-fast-forward.                                                                                                                                         |
| `canary overlay remove <name> [--force]`    | Deregister the overlay and delete its clone. Refuses when the clone has local modifications, or when its git status cannot be read; `--force` deletes it anyway.                                                                                                                                   |

### Source grammar

`add` accepts the same source forms used elsewhere in the ecosystem:

- `github:owner/repo` — shorthand for `https://github.com/owner/repo.git`
- a full git URL — `https://…/owner/repo.git`, `git@host:owner/repo.git`,
  `ssh://…`
- a local filesystem path — useful for testing an overlay before publishing

The overlay **name** (registry key and clone directory) is `<owner>-<repo>`, or
the path basename for a local source.

### Authentication

`overlay add` clones with your existing git credentials (SSH keys or a
credential helper). There is no Canary-managed auth. A private overlay that your
credentials cannot reach fails at clone time with a message distinguishing a
network problem from an access-denied one; nothing is registered on failure.

---

## How overlays are discovered

Overlay skills are one tier in Canary's skill precedence chain:

```text
bundled  <  overlay  <  global (~/.canary/skills/)  <  local (.canary/skills/)
```

A skill defined in your project (`local`) always wins over the tiers below it.
See [Skill Discovery](../specs/skill-discovery.md) for the full rules.

### Replacing a bundled skill needs `overrides:`

A skill in any tier above bundled can take a bundled skill's name, but it has to
say so in its frontmatter (ADR 0055, #1972):

```yaml
---
name: canary-blackhawk
overrides: canary-blackhawk
---
```

Without that line, `canary skills run` refuses the skill and exits `2`,
`canary skills list` marks it `[error]`, `canary overlay lint` reports an error,
and `migrate --apply` does not deploy it (`--check` reports it as `refused` and
exits `1`). With it, every `skills run` prints
`<name>: running <tier> copy <path>, overriding the bundled skill` to stderr,
`skills list` marks the row `[overrides bundled]`, and `canary doctor` lists it
under `engine:core-overrides`. The rule exists because a replaced `cli:` gate's
exit code becomes the gate's verdict; the declaration makes that a visible
choice.

`canary skills list` shows overlay skills under an `Overlay skills (<name>)`
group, one per overlay.

### Overlay personas: new ids are free, a core one needs `"overrides": true`

An overlay can ship `.canary/personas.json` to extend the persona vocabulary
skills consult (#462). It merges with the same `(precedence, name)` rule as
skills. A new id is simply added. Replacing a **core** persona (the id match
ignores case) or moving the core fallback has to be declared (#1976), the same
way a skill declares `overrides:`:

```json
{
  "fallback": "field",
  "overridesFallback": true,
  "personas": [
    {
      "id": "manual",
      "overrides": true,
      "label": "Manual tester (Acme)",
      "audience": "…",
      "depth": "guided",
      "formats": ["numbered-steps"],
      "reasoning": true
    },
    {
      "id": "field",
      "label": "Field engineer",
      "audience": "…",
      "depth": "guided",
      "formats": ["numbered-steps"],
      "reasoning": true
    }
  ]
}
```

Without the declaration the core persona or fallback is kept, and a warning
naming the overlay and the id is added to every resolution's `warnings`. It
shows up in the `persona` block of each `analyze_file` MCP response. A persona
is advice rather than a gate, so there is nothing to fail. Refusing means the
overlay's text never quietly becomes the answer. Every resolution also reports
`origin` and `fallbackOrigin` (`"core"` or `"overlay:<name>"`). Its `reason`
names the overlay whenever an overlay supplied the persona or set the fallback.
An id that another overlay added is not core, so replacing it needs no
declaration.

`canary doctor` reports the same refusals before any resolution does (#2033).
Its `engine:persona-overrides` row warns for each undeclared replacement and
each undeclared fallback change, naming the overlay and the id. A
`personas.json` that is not a JSON object is skipped as `cannot verify`. Doctor
counts any entry with a core id, even one the engine would drop for a missing
field, because core is kept either way.

---

## Arbitration: when two overlays ship the same skill name

With more than one overlay registered, two overlays can ship a skill of the
**same name**. Which definition wins is decided by a declared **`precedence`**:

- Each overlay entry in `overlays.json` may carry a numeric `precedence`.
  **Higher wins.** An absent or `null` precedence counts as **0**.
- A collision is **resolved** only when exactly one contending overlay holds the
  highest precedence. If two overlays tie (e.g. both undeclared, both 0), the
  winner is **accidental** (falls back to directory-name order) — that is the
  case you want to eliminate.

Diagnostics:

```bash
canary overlay list --conflicts   # list every skill-name collision + both sources
canary doctor                     # fails on any UNRESOLVED collision, with a remedy
```

A skill's name is the one the loader uses: its frontmatter `name:`, or the
directory when `name:` is absent. Two overlays that ship `name: canary-katana`
under different directory names collide, and the report names the directory
wherever it differs from the name.

`overlay list --conflicts` prints each colliding skill, every overlay that ships
it (with its effective precedence), and whether it is resolved, so it doubles as
a CI gate: exit 0 when no collision is unresolved, 1 when one is, and 3
(abstained) when it compared nothing, because no overlay is registered or the
registered ones ship no skills. `canary doctor` reports an unresolved collision
as a failing `engine:overlay-conflicts` check, and skips that check when it read
no skills, for the same reason.

**To resolve a collision**, set a higher `precedence` on the overlay you want to
win in `~/.canary/overlays.json`:

```jsonc
{
  "schemaVersion": 1,
  "overlays": [
    { "name": "org-primary-overlay", "precedence": 10 /* … */ },
    { "name": "org-legacy-overlay", "precedence": 1 /* … */ },
  ],
}
```

Both runtimes honor this identically: the TS diagnostics above and the Python
skill loader compute the **same** winner, so `doctor` never reports a winner the
loader disagrees with.

---

## Linting an overlay

`canary overlay lint <name|path>` validates an overlay clone against the
authoring contract, so frontmatter chaos, dead `cli:` paths, and invalid doctor
manifests are caught mechanically instead of at a consumer's first run. It
checks, per skill under `<overlay>/.canary/skills/<name>/SKILL.md`:

1. **Frontmatter floor** — `name` and a non-empty `description` are present.
2. **`deploy_to` targets** — every value is a shape canary itself can emit (the
   list in `ts/src/core/test-shapes.ts`: `api`, `e2e_ui`, `frontend_unit`,
   `unit`, `load`, `performance`, `mobile`, `accessibility`, `visual`,
   `contract`, `mutation`, `integration`, `synthetic_data`, and the rest) or the
   `all` sentinel. Any other value is a **warning**, not an error: it is fine
   when it matches a consuming repo's custom `canary_shape`, and a typo
   otherwise.
3. **`cli:` paths** — the script exists and resolves _inside_ the skill
   directory (a path that escapes is rejected).
4. **Core overrides** — a skill named like a bundled skill declares
   `overrides: <name>`, or it is an **error** (ADR 0055). See
   [Replacing a bundled skill](#replacing-a-bundled-skill-needs-overrides).
5. **Skill names** (#1973) — each a **warning**: the directory differs from
   `name:` (the loader and `--conflicts` know the skill by `name:`); the name
   has non-ASCII characters (a Cyrillic `а` passes for an ASCII `a`); the name
   folds onto a bundled skill's name by case or the `canary-` prefix
   (`Canary-Cassandra`, `savant`), or onto a core name a planned rename will add
   (`quarantine`, from #1912, and the bare names from #1862); or two directories
   declare the same name, so the loader keeps only one.

Plus one overlay-level check: **`.canary/doctor.json`** (if present) must pass
manifest validation — the same `loadManifest` `canary doctor` uses, so the lint
and doctor never disagree.

Errors exit non-zero; warnings (e.g. a directory with no `SKILL.md`) are
advisory and don't fail. `--json` emits `{ overlay, skillsChecked, findings }`
for tooling. The target is a tracked overlay **name** or a filesystem **path**
(same name-vs-path rule as `--from`).

**Wire it into CI** — an unenforced lint is shelf-ware. In the overlay repo:

```yaml
# .github/workflows/overlay-lint.yml
name: Overlay Lint
on: [push, pull_request]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npx --yes -p canary-test-cli canary overlay lint . # the repo root IS the overlay
```

---

## On-disk layout

```text
~/.canary/
  overlays/
    example-org-example-overlay/   # full git clone
  overlays.json                    # registry: name, source, ref, path, addedDate, consent, precedence
  skills/                          # legacy hand-installed global skills — still work
```

`overlays.json` is managed by the `overlay` commands. You normally do not edit
it by hand — the exception is `precedence` (see
[Arbitration](#arbitration-when-two-overlays-ship-the-same-skill-name)), which
you may set to declare a collision winner. The skill loader scans the clone
directories directly for skills and reads `overlays.json` **read-only**, solely
for that precedence ordering.

---

## Updating and freshness

`overlay list` reports freshness against your clone's last-known state of the
remote — it does not fetch. Run `overlay update` to fetch and fast-forward.
`canary doctor` reads the same last-fetch time and **warns** (it never fails)
when a clone has not been fetched in over 7 days, or has no fetch on record, so
a stale "up to date" cannot pass silently. Pinned clones are exempt: they track
no remote branch, so a fetch would not change what they report. If you have
edited files inside a clone, `update` refuses and prints the clone path so
nothing is silently discarded; commit or stash your changes, or remove and
re-add the overlay.

Consent for an overlay's `command-succeeds` doctor checks covers those commands
**at the commit you approved them**, so an `update` that moves the clone to a
new commit asks again (#2029): `update` prints
`overlay "<name>": moved from <old> to <new> …`, `doctor` skips those checks
until you re-run `canary overlay add <source>`, and that re-add records the new
commit. See
[Consent and `command-succeeds`](doctor.md#consent-and-command-succeeds).

---

## Deploying overlay skills with `canary migrate`

`canary migrate` converts a harness-scaffolded project to Canary's layout. Pass
`--from` to also deploy an overlay's skills (those whose `deploy_to` frontmatter
matches a detected project shape) into the target's `.canary/skills/`:

```bash
# Deploy from a tracked overlay by name
canary migrate --from example-org-example-overlay

# With exactly one overlay tracked, --from defaults to it
canary migrate

# A value with a path separator is used as a path, not a name
canary migrate --from ../example-overlay
```

Resolution:

| `--from` value                               | Resolved as                                   |
| -------------------------------------------- | --------------------------------------------- |
| a bare name (`example-org-example-overlay`)  | a tracked overlay under `~/.canary/overlays/` |
| a value with a `/` (`../x`, `/abs/x`, `./x`) | that filesystem path directly                 |

- **Default:** with no `--from` and exactly one tracked overlay, `migrate` uses
  it and says so. With none tracked, no overlay skills are deployed. With more
  than one, `migrate` asks you to pick one with `--from <name>`.
- **A bare name is never a path** — a same-named directory in your working
  directory cannot shadow a tracked overlay, and a mistyped name fails with the
  list of tracked overlays rather than silently resolving to a stray path.

> **`--overlay <path>` is deprecated.** The old `--overlay <path>` option (point
> `migrate` at an overlay checked out as a filesystem sibling) still works but
> prints a deprecation notice — use `--from` instead. If both are given,
> `--from` wins.

### Shape is a set, not a single value

A monorepo does not have one shape. An e2e package is `e2e_ui` while a library
package is `frontend_unit`, and both are true at once. `migrate` therefore
resolves a **shape set** — the deduplicated union of the root shape (when the
root probe hits) and every workspace package's shape — and deploys for the whole
union:

- A skill deploys when its `deploy_to` names **any** shape in the set, or the
  `all` sentinel.
- A skill matching two shapes in the set is deployed **once**. The overlay is
  walked in a single pass, so `.deploy-manifest.json` is read and written
  exactly once however many shapes resolved.
- An **empty** set behaves exactly like an undetected shape did before: only
  `deploy_to: [all]` skills deploy.

The scalar shape printed as `**Shape:**` is the narrower question "what one
shape is this repo?", and it stays `unknown` when packages disagree. The set is
what drives deployment, so the two can legitimately differ — a mixed monorepo
reports `Shape: unknown` while still deploying for both of its shapes.

An explicit `canary_shape` in `.canary/company.json` still outranks detection
for the scalar, and its value joins the union.

---

## Freshness gate & drift (`migrate --check`)

Deployed overlay skills go stale silently: a consuming repo only refreshes them
when someone remembers to re-run `migrate`.
`canary migrate --from <overlay> --check` is the gate that makes drift loud. It
reports (without writing) how the target's deployed skills compare to the
overlay that owns them and exits with a drift-aware code:

| Exit | Meaning                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | In sync — every deployed overlay skill is current.                                                                                                                                                                                                                                                                                                                                             |
| `1`  | **Drift** — the overlay carries newer deployable skills (`stale`) or ones the target is missing.                                                                                                                                                                                                                                                                                               |
| `2`  | **Local edits** — a deployed skill was hand-modified; one-way ownership refuses to overwrite it.                                                                                                                                                                                                                                                                                               |
| `3`  | **Abstained** — nothing was verified, either because no overlay could be resolved at all (track one with `canary overlay add`, or pass `--from <overlay>`) or because the resolved shape set matched zero overlay skills (fix shape resolution — `canary_shape` in `.canary/company.json`, or `--framework` — or the overlay's `deploy_to` lists). A gate that checked nothing has not passed. |

```bash
canary migrate --from example-org-example-overlay --check          # human-readable
canary migrate --from example-org-example-overlay --check --json   # machine-readable
```

`--json` emits a machine-readable summary, where each skill's `status` is
`current` \| `stale` \| `missing` \| `local_edit`:

```text
{ shape, shapes, overlay_path, in_sync, has_drift, has_local_edits, checked,
  abstained, exit_code, skills: [{ skill_name, dir_name, status, detail }] }
```

`checked` is the gate's denominator — how many skills it actually verified.
`abstained: true` (exit `3`) means that denominator was zero.

`shapes` is the shape **set** the gate resolved — the same set `migrate` deploys
for, so `--check` can never report in sync about skills it never examined. The
scalar `shape` is unchanged and keeps its meaning; `shapes` is purely additive,
so an existing consumer of this payload is unaffected.

If you migrated with `--framework`, pass the same `--framework` to `--check`.
The gate resolves its shape set the way `--apply` did. This matters for a
framework with no scaffold template (locust, stryker, pact, axe-core,
backstopjs). Its `--apply` writes no config that detection can find later, so a
`--check` without the flag sees zero matching skills and abstains (#1353).

A `--framework` name canary does not know is rejected on every mode before
anything runs or is written: the command exits `1` and lists the known names,
rather than falling back to detection (#1416). Names match case-insensitively,
so `--framework Playwright` is the same as `--framework playwright`.

### `migrate --apply` abstains on the same tree

`--apply` uses the same denominator as `--check`: the overlay skills whose
`deploy_to` covers the resolved shape set. When an overlay is given (`--from`,
or the single tracked overlay) and that denominator is zero, the apply deployed
nothing, so it prints the same **Abstained** block, with the same shape
remediation, and exits `3` instead of `0` (#1207). `--json` carries
`abstained: true`.

| Exit | Meaning                                                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Applied: at least one overlay skill matched (copied, refreshed, or already current), or no overlay was given and only config was scaffolded. |
| `1`  | Error: no harness project, unresolvable overlay, or a workflow collision.                                                                    |
| `2`  | Refused: the deploy manifest exists but cannot be used (see below). Nothing was written.                                                     |
| `3`  | **Abstained**: an overlay was given and zero of its skills match this project's shapes.                                                      |

An unknown framework is not part of the rule, because `--check` does not consult
it and skills deploy either way. A dry run without `--apply` keeps its advisory
zero and exits `0`.

### One-way ownership (the safety guarantee)

Deployment is **strictly one-way**: the overlay owns every file it deploys.
`migrate --apply` refreshes a skill only when the deployed copy still matches
what was last deployed (tracked in `.canary/skills/.deploy-manifest.json`) and
the overlay has moved on. If the deployed copy has **local edits** — it differs
from both the overlay and the recorded deployment, or was hand-placed with no
provenance — `--apply` skips it and `--check` reports it as `local_edit` (exit
`2`). An automated update PR can therefore never clobber hand modifications:
reconcile them first (revert, or upstream the change into the overlay).

A manifest that is **missing** counts as empty. One that exists but cannot be
used (it does not parse, for example after a merge conflict, cannot be read, or
is a link to a file that does not exist) stops every mode with exit `2` and a
message on stderr, and nothing is written. Restore the file from version
control. If you delete it instead, every deployed skill that differs from the
overlay is treated as a local edit.

---

## Workflow templates (`.github/workflows/`)

An overlay can ship GitHub Actions workflow templates as skill assets and have
`migrate` install them, so an adopting repo ends up with a **running** guardian
rather than skills and no CI. Declare them in the skill's frontmatter:

```yaml
---
name: canary-pr-guardian
overrides: canary-pr-guardian # a bundled name, so the override is declared
deploy_to: [api, e2e_ui]
install_workflows: [templates/canary-guardian.yml]
workflow_template_version: 2
---
```

- Paths are **relative to the skill directory**; one that escapes it (absolute,
  or climbing out with `..`) is refused, because an overlay is third-party
  content.
- An entry may carry a **shape prefix** to pick a variant —
  `install_workflows: [api:templates/guardian-api.yml, e2e_ui:templates/guardian-ui.yml]`.
  A prefixed entry installs when its shape is in the same resolved
  [shape set](#shape-is-a-set-not-a-single-value) that drives `deploy_to`, so a
  skill that deploys to none of those shapes installs no workflow either — and a
  monorepo resolving both `api` and `e2e_ui` installs **both** variants above.
- The file is installed as `basename(template)` under `.github/workflows/`.
- `workflow_template_version` is recorded in
  `.canary/skills/.deploy-manifest.json`. It is what lets a **corrected**
  template reach repos that already adopted a broken one — without it, the
  report could only say "these differ".

### Your CI is yours (the other ownership rule)

Workflow install deliberately does **not** follow the one-way overlay ownership
above. A consumer's `.github/workflows/` is their territory:

| Target state                              | What `migrate --apply` does                     |
| ----------------------------------------- | ----------------------------------------------- |
| absent                                    | writes the template (`installed`)               |
| byte-identical                            | nothing (`skipped`)                             |
| differs, unmodified since canary wrote it | **reports** `outdated` (vN installed, vM ships) |
| differs, edited locally / no provenance   | **reports** `conflict`                          |
| any of the above with `--force`           | overwrites (`updated`) — the deliberate case    |
| declaring skill skipped as locally edited | **withholds** the install (`withheld`)          |
| two overlay templates claim one filename  | **aborts** — `--check` reports `collision`      |

One rule does carry over from skill deployment: **a skill skipped as locally
edited installs nothing.** If the deployed copy of a skill under
`.canary/skills/` differs from the overlay and from its recorded provenance,
`migrate` refuses to overwrite it — and every template that skill declares is
reported `withheld` instead of installed, in both the dry run and `--apply`. It
was never sound to say "skipped — local edits, not overwritten" while writing
that same skill's files to `.github/workflows/` anyway.

That is also how a consumer durably declines a template: the install list is
read from the **overlay's** copy of `SKILL.md`, so editing the deployed copy to
drop an entry only takes effect because the edit itself withholds the skill's
installs. Delete the workflow once, keep the local edit, and re-running
`migrate --apply` will not put it back. `--force` remains the way to say you
meant it.

Nothing is ever overwritten without `--force`, and workflow status **almost
never changes the `migrate --check` exit code**: `--check` reports what it would
install (in the `workflows` array of `--json`), but does not fail your build
over a workflow you tuned yourself. Clobbering hand-tuned CI, or nagging that it
is "stale", would be a worse failure than the partial adoption this solves.

**`collision` is the one exception** (#1102). That exclusion exists so canary
never fails your build over a file _you_ own; a collision is the opposite — two
templates in the **overlay** claim one `.github/workflows/` filename, which is
canary's defect and unfixable from your side. Neither variant is installed,
because choosing one would be a coin flip you cannot see.

`migrate --dry-run` and `--apply` **abort** on a collision, so the preview still
matches what apply does (#1008). `--check` is a read-only gate, so it reports
instead: a `collision` row naming both sources, `in_sync: false`, and exit `1`.
No new exit code — a collision is drift, it just lives in the overlay. It is
also reported ahead of abstention: a gate holding a concrete finding must not
announce that it checked nothing. Renaming one template is the only fix;
`--force` overwrites one variant rather than resolving the ambiguity, so it is
deliberately never suggested.

## Adoption report (`migrate --adoption-report`)

A half-adopted repo is quiet. Overlay skills sit in `.canary/skills/`, so it
_looks_ adopted, while no workflow was ever installed and the guardian never
runs. `--adoption-report` names each piece so the gap can be pointed at:

```bash
canary migrate --from example-org-example-overlay --adoption-report
canary migrate --from example-org-example-overlay --adoption-report --json
```

It reports seven pieces, in adoption order — the first `missing` line is the
step to fix, because nothing below it can work without it:

| Piece           | Present when                                              |
| --------------- | --------------------------------------------------------- |
| `company_json`  | `.canary/company.json` exists in the repo                 |
| `shape`         | at least one test shape resolved                          |
| `path_pointers` | `coverage_report_path` / `sut_controllers_path` declared  |
| `overlay`       | an overlay is tracked or passed with `--from`             |
| `skills`        | every shape-matching overlay skill is deployed            |
| `manifest`      | `.canary/skills/.deploy-manifest.json` records provenance |
| `workflows`     | every declared `install_workflows` template exists in CI  |

Three properties are deliberate:

- **It writes nothing.** The skill and workflow pieces come from the same
  non-writing path `--check` uses, so the report is pure observation.
- **It runs without an overlay.** "No overlay is tracked" is itself the most
  common gap, so the report answers rather than refusing.
- **An edited workflow counts as present.** Your CI is yours (above). A workflow
  that differs from the template was adopted and then tuned — that is a
  freshness question for `--check`, not an adoption gap. Only a declared
  template with no file at all is `missing`.

The `skills` piece checks **detected shapes only**. The report has no way to
know which `--framework` the repo was migrated with. A repo migrated with a
scaffold-less framework override can therefore show `skills` as `unknown` with
zero matches while its skills are deployed. The piece's detail says so. Use
`canary migrate --check --framework <name>` to verify those skills.

Exit codes: `0` every piece present, `1` at least one piece missing, `3` nothing
was verifiable (an abstention, never a pass — see
[ADR 0009](../knowledge/decisions/0009-exit-3-reserved-for-abstained.md)).
Pieces the report could not reach are printed as `unknown` and are never counted
as verified: `path_pointers` with nothing declared is `unknown`, not missing,
because a template with no pointer falls back to its own default and whether
that default fits the repo is not knowable from the repo.

### Scheduled auto-update recipe

Wire the gate into a cron workflow in the **consuming** repo so drift opens a PR
instead of rotting. On drift (exit `1`) it applies the refresh and opens a PR; a
local-edit stop (exit `2`) fails the run for a human instead of forcing an
overwrite.

```yaml
# .github/workflows/overlay-freshness.yml
name: Overlay Freshness
on:
  schedule:
    - cron: '0 6 * * 1' # Mondays 06:00 UTC
  workflow_dispatch:
jobs:
  freshness:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm i -g canary-test-cli
      - name: Check overlay freshness
        id: check
        run: |
          set +e
          canary migrate --from example-org-example-overlay --check --json > freshness.json
          echo "code=$?" >> "$GITHUB_OUTPUT"
      - name: Fail on local edits (needs a human)
        if: steps.check.outputs.code == '2'
        run: |
          echo "::error::A deployed overlay skill has local edits — reconcile before auto-update." 
          cat freshness.json
          exit 1
      - name: Apply refresh and open PR
        if: steps.check.outputs.code == '1'
        run: canary migrate --from example-org-example-overlay --apply
      - name: Open PR
        if: steps.check.outputs.code == '1'
        uses: peter-evans/create-pull-request@v6
        with:
          branch: chore/overlay-freshness
          title:
            'chore: refresh overlay skills from example-org-example-overlay'
          commit-message:
            'chore: refresh overlay skills (canary migrate --apply)'
          body: |
            Automated overlay freshness update. The tracked overlay carries newer
            deployable skills than this repo carried; `canary migrate --apply`
            refreshed them. Deployment is one-way — skills with local edits were
            left untouched.
```

> Replace `example-org-example-overlay` with your tracked overlay name (or a
> path). `create-pull-request` is a third-party action; swap in your team's PR
> tooling if you prefer. `ACME`-style placeholder names are fine in your own
> copy — the gate cares only about the overlay reference you pass to `--from`.
