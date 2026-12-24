---
number: 0051
title: One shared skill hardening module, held to ts/src by one corpus
date: 2026-12-01
status: accepted
tier: medium
source: https://github.com/bop-clocktower/canary/issues/1780
---

<!-- markdownlint-disable-file MD025 -->

# ADR 0051 — One shared skill hardening module, held to `ts/src` by one corpus

**Status:** accepted **Date:** 2026-12-01 **Deciders:** Bri Stevenski
(maintainer), signed off 2026-12-02 **Related:**
[#1780](https://github.com/bop-clocktower/canary/issues/1780) (this decision);
[#1782](https://github.com/bop-clocktower/canary/pull/1782) (canary-batgirl,
issue 619, the canonical fixes); PRs #1775, #1776, #1779, #1787, #1790 (the
per-skill hardening PRs);
[#1818](https://github.com/bop-clocktower/canary/issues/1818) (hawk-dove bidi
gap found while drafting this); ADR 0010 (conformance registry, partitioned by
runtime); ADR 0019 (`/agents/skills` typecheck); ADR 0031 (byte-identical copy
held equal by a test); ADR 0045 and ADR 0048 (`agents/skills/lib/contracts`
precedent)

## Context

Issue #1780 found three hardening classes that recurred across new skills:
Markdown output that escaped metacharacters but left GFM extended autolinks live
(`https://…`, `www.`, a bare email), directory reads that followed a symlink out
of the repository, and parse or read errors that forwarded `err.message`, which
can quote file bytes. Every affected PR is now fixed (#1775 harley, #1776
evidence export, #1779 dev-pipeline, #1790 ivy, #1782 batgirl, #1787 hawk-dove).
What is left is that the fix lives in several hand-kept copies.

**Escaping copies in skills today.** Each is a local module its skill's
renderers import:

| File (under `agents/skills/claude-code/`) | Exports                                                | How it differs                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canary-batgirl/scripts/text.mjs`         | `MAX_TEXT` (200), `plain`, `md`                        | The reference. Collapses whitespace and trims; strips CSI/OSC/two-byte ESC; flattens C0, DEL, C1, U+2028/9 and bidi controls; escapes ``[\\`*_[\]()#+!\|<>~{}&]``; defangs autolinks as `https\[:\]//`, `www\[.\]`, `a\[@\]b`.                                                                                                                                    |
| `canary-ivy/scripts/text.mjs`             | `MAX_TEXT` (160), `plain`, `md`                        | Same code as batgirl. Only the clamp default (160) and comments differ.                                                                                                                                                                                                                                                                                           |
| `canary-dev-pipeline/scripts/escape.mjs`  | `MAX_TEXT`, `clean`, `md`, `cleanDeep`, `escapeRegExp` | `clean` does not collapse whitespace or trim. The ANSI pattern drops any ESC plus one printable byte (`\x1b[ -~]?`). `MD_META` leaves `()+{}` alone (parentheses only link after an escaped `]`). Adds `cleanDeep` with collision-safe JSON keys (`key~2`) and `escapeRegExp`.                                                                                    |
| `canary-hawk-dove/scripts/escape.mjs`     | `clean`, `md` (`MAX_TEXT` not exported)                | `CONTROL` has **no bidi controls**, so U+202E passes through (filed as #1818). Breaks autolinks with an invisible U+200B inside each trigger instead of bracket defanging, so the output differs from every other copy and the zero-width space survives a copy-paste.                                                                                            |
| `canary-harley/scripts/safe.mjs`          | `safe`, `safeView`                                     | A different model. Replaces backticks with `'`, escapes a block marker or `12.` list opener at the start of a value, defangs autolinks without backslashes and skips an `@` already in brackets (idempotent). `MD_META` is narrower (`#`, `_`, `!`, `(` not escaped). Has no ANSI pattern. Clamps by UTF-16 length, after escaping, with a `…[truncated]` suffix. |

One hostile string, `a<U+202E>b https://x.test #12 @u (y)`, run through each
`md` on `02f8ab56` (harley through `safeView`): batgirl gives
`a b https\[:\]//x.test \#12 \[@\]u \(y\)`; dev-pipeline the same but with `(y)`
unescaped; harley also leaves `#12` unescaped; hawk-dove keeps U+202E and prints
`https:/<U+200B>/x.test`.

**Escaping in `ts/src` today.** `ts/src` is a separate package. Per AGENTS.md
("Skill CLIs are self-contained and cannot import the helper") and the
`harness.config.json` layers (`skills` may depend on `skills-lib`; no `ts/src`
layer may), the two sides cannot import each other.

- `ts/src/analysis/evidence/render.ts` has its own `plain`/`md`/`code`. `md`
  defangs autolinks with unescaped brackets (`[:]//`) and escapes syntax as HTML
  numeric entities (`&#42;`), not backslashes. `plain` clamps at 400 UTF-16
  units with no ellipsis.
- `ts/src/guardian/mutation-text.ts` does not escape: `mdCode` and `mdReason`
  wrap untrusted text in a code span with a fence one backtick longer than any
  run inside, because a code span is where GitHub autolinks neither `#N`,
  `@user` nor a URL (#1673, #1680).
- `ts/src/analysis/{batwoman,clocktower,judomaster,manhunter,rewind}/render.ts`
  and `ts/src/history/flake/render.ts` contain **no escaping helper at all**.
  Whether untrusted text reaches them unescaped was not audited here.

**Symlink-safe reads** are also per-skill, with two policies and three
implementations. `canary-batgirl/scripts/read.mjs` and
`canary-hawk-dove/scripts/files.mjs` `lstat` every segment from the root down
and refuse any symlink, then confirm realpath containment.
`canary-ivy/scripts/walk.mjs` also refuses symlinks, but checks only each entry:
a symlinked test file or directory found in the tree, or a symlinked path named
directly, is listed as refused and never read. The parent segments of a named
path are not checked. `canary-dev-pipeline/scripts/target.mjs` (`containedIn`)
is the only one that follows a link, as long as its realpath stays inside the
realpath'd root. Containment tests differ too: batgirl, hawk-dove and ivy
(`within`) test `rel === '..' || rel.startsWith('..' + sep)`, while dev-pipeline
(`insideRoot`) and `canary-harley/scripts/out-dir.mjs` (`isInside`) test
`rel.startsWith('..')`, which also refuses a child named `..foo`.

**Content-free errors** are per-skill as well: `canary-batgirl/scripts/read.mjs`
and `canary-ivy/scripts/safe-read.mjs` each keep their own `POSITION` regex that
lifts only the position out of a `JSON.parse` message.

**Shared skill code already has a home.** `agents/skills/lib/` holds
`is-main.mjs`, `parse-args.mjs`, `js-literals.mjs`, `jsx-text.mjs`,
`scan-baseline*.mjs` and `contracts/` (ADR 0045, ADR 0048); 36 skill script
files import from it. Each module has its own test under `agents/skills/test/`
(`is-main.test.ts`, `parse-args.test.ts`, `jsx-text.test.ts`,
`contracts-*.test.ts`), and `lib-portability.test.ts` lints every `lib/*.mjs`
against an ES-builtins-only `no-undef` config, because `lib/` is vendored
verbatim into consumer repos. It ships: `npm/scripts/build-engine.mjs`
(`stageSkills`) copies `agents/skills` minus `test/`, manifests and config into
the package, and `npm/package.json` `files` lists `agents/`.

**Cross-package parity already has a precedent.**
`ts/test/redact-parity.test.ts` runs the npm reporter's redaction cases through
both implementations, and `ts/test/manhunter-ledger-cause-parity.test.ts` checks
a `ts/src` mirror against canary-katana's own lists by reading the skill file
from the repo root.

## Decision

1. **One shared, tested hardening module under `agents/skills/lib/`** owns all
   three #1780 classes for skills:
   - **Markdown/GFM escaping with autolink neutralisation**: a `plain` (one
     inert line: ANSI stripped, C0/C1/DEL/U+2028/9/bidi flattened, whitespace
     collapsed, clamped by code point) and an `md` (`plain`, then metacharacters
     escaped, then `https://`, `www.` and bare-email triggers defanged with
     escaped brackets). `#N` and `@user` are neutralised where the output lands
     on GitHub. canary-batgirl's `text.mjs` (#1782) is the starting point.
   - **Symlink-safe directory reads**: `lstat` from the root down plus realpath
     containment, with one containment predicate
     (`rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))`).
   - **Content-free parse/read errors**: a helper that turns a read or parse
     failure into a fixed message plus, at most, a position or an `errno` code,
     and never forwards `err.message`.
2. **The skills migrate to it.** batgirl, ivy, dev-pipeline, hawk-dove and
   harley drop their local copies (`text.mjs`, `escape.mjs`, `safe.mjs`) and
   their local containment and `POSITION` helpers, and import the shared module.
   Skill-specific extras that are not one of the three classes stay local:
   dev-pipeline's `cleanDeep` and `escapeRegExp`, harley's block-marker `lead`
   and `safeView`. A skill's clamp default stays a parameter it passes.
3. **`ts/src` keeps its own helpers.** `ts/src` cannot import skill code and
   this ADR does not change that. `evidence/render.ts` and
   `guardian/mutation-text.ts` keep their implementations.
4. **One hostile-input conformance corpus holds both sides equal.** A single
   data fixture lists hostile inputs and, for each, the property every
   implementation must satisfy (for example: no live autolink, no bidi or
   control character, no raw newline, no forwarded file bytes, clamp honoured).
   The `agents/skills` tests run it against the shared module, and the `ts`
   tests run it against each `ts/src` helper. A case added for one side runs
   against the other the same day.
5. **This ADR builds nothing.** The module, the corpus, the migrations and their
   tests are follow-up work, test first.

### Assumptions made

Routine defaults taken in autonomous mode. Each is the follow-up's to confirm or
override.

- **The corpus asserts properties, not byte-identical output.** `ts/src` already
  uses three output styles (backslash escapes, HTML entities, code spans), and
  each is safe. Requiring identical bytes would force a rewrite of working
  renderers for no security gain. Each case names the property it checks.
- **Location and name.** The module is `agents/skills/lib/hardening.mjs` (one
  file, or `lib/hardening/` if it passes the 300-line file budget). The corpus
  is a JSON file under `agents/skills/test/fixtures/` that `ts/test` reads by a
  repo-root path, as `manhunter-ledger-cause-parity.test.ts` reads skill files.
  It sits under `test/`, so it is not shipped.
- **Default symlink policy is the strict one** (refuse any symlink segment),
  with an explicit opt-in to follow a link that resolves inside the root. That
  opt-in keeps dev-pipeline's current behaviour without a silent change. ivy
  already refuses symlinks, so it takes the strict default. The one change for
  ivy is that the default also checks the parent segments of a named path. The
  ivy migration PR adds a test for that and records it in the CHANGELOG.
- **Autolink defang style is batgirl's** escaped brackets. hawk-dove's U+200B
  form is retired with its copy.
- **`#N` and `@user`**: whether a backslash before `#` stops GitHub issue
  linking is [UNVERIFIED]. The corpus records the rendered result as a case, and
  the module adds a stronger neutraliser only if the case shows it is needed.
- **The six `ts/src` renderers with no helper** (`batwoman`, `clocktower`,
  `judomaster`, `manhunter`, `rewind`, `history/flake`) are audited as part of
  the follow-up. Any that print untrusted text join the corpus run; any that do
  not are recorded as out of scope.
- **The corpus registers as a skill-layer and engine-layer conformance row**,
  per ADR 0010's partition by runtime, rather than adding a fourth registry.
- **No discovery, analysis or proposal files** were written under
  `docs/architecture/`. The fork was answered at the fleet's CONFIRM step, and
  this record carries the options.

## Consequences

### Positive

- A hardening fix lands once for all migrated skills. Today a new class has to
  be found and fixed in five files, and #1818 shows one copy already missed a
  class the others have.
- New skills import the helper instead of copying one, so the #1780 classes stop
  recurring per skill.
- The corpus gives `ts/src` a regression net it does not have today, and makes
  the unaudited renderers visible.
- The module follows an existing, shipped pattern (`agents/skills/lib/`,
  `contracts/`), so packaging and typechecking need no new mechanism.

### Negative

- **A bug in the shared module reaches every migrated skill at once.**
  Mitigation: the module's own unit tests plus the corpus, and migrating one
  skill per PR so a regression shows in one skill's snapshots first.
- **Migrations change output bytes.** hawk-dove's autolink style, harley's
  escaping of `#`, `_`, `!`, and dev-pipeline's whitespace handling all move to
  the shared behaviour, so their snapshot and golden tests change. Mitigation:
  each migration PR states the output diff; none of these outputs is a machine
  contract.
- **`ts/src` and skills still hold two implementations.** The corpus keeps them
  equal on the properties it lists, not on everything. Mitigation: add a corpus
  case with every new hardening finding, on whichever side it was found.

### Neutral

- **Packaging.** A new `agents/skills/lib/*.mjs` ships with the skills that
  import it with no change: `stageSkills` in `npm/scripts/build-engine.mjs`
  copies all of `agents/skills` except `test/`, manifests and config, and
  `npm/package.json` `files` lists `agents/`. The corpus, under `test/`, does
  not ship, which is intended.
- **Portability gate.** `agents/skills/test/lib-portability.test.ts` lints every
  `lib/*.mjs` for bare Node globals, so the module must import `node:fs`,
  `node:path` and `process` explicitly. It is vendored verbatim into consumer
  repos (`.canary/lib/`).
- **Typecheck.** `agents/skills/tsconfig.json` includes `test` and skill
  `scripts/`, so the new module is typechecked through its imports and its test
  (ADR 0019).
- **Entropy and perf ratchets.** A lib module that a skill imports is reachable
  from the skill `cli.mjs` entries, so it needs no `entropy.entryPoints` row
  once a skill uses it. If the module lands in a PR before any skill imports it,
  it reads as dead code and must be declared in both `entropy.entryPoints` and
  `performance.entryPoints` in that PR (or the first migration ships with it).
  Fan-in on `agents/skills/lib/*.mjs` is already allowanced in
  `.harness/perf-baseline.json` (`fan-in`, human-approved 2026-11-28), but each
  new importer still counts toward `maxViolations`. This ADR changes no config.
- **Docs this makes wrong, once implemented.** AGENTS.md's "Skill CLIs are
  self-contained and cannot import the helper" is about `ts/src` helpers and
  stays true, but AGENTS.md should name the new lib module as the place skill
  output is made safe. The five local copies' header comments ("the one place …
  every renderer imports this module") become false and go with the copies.

## Alternatives Considered

- **(B) Shared module plus a byte-identical stamped copy in `ts/src`, held by a
  drift test (the ADR 0031 `voice/lines.json` pattern).** Rejected. ADR 0031
  copies a data file; this would copy code across packages with different module
  systems and lint rules (`.mjs` with JSDoc versus strict TypeScript). It would
  also force `ts/src`'s HTML-entity and code-span renderers onto backslash
  escaping, which they do not need, and every fix would still be made twice with
  a stamp step in between.
- **(C) No shared code; only a shared conformance corpus.** Rejected. It catches
  drift after the fact but leaves five skill copies to fix by hand. #1818 is the
  case it would catch late: the corpus would flag hawk-dove's missing bidi
  controls, and the fix would still be a sixth manual edit. New skills would
  keep copying a helper.
- **(D) Do nothing; close #1780.** Rejected. The copies have already diverged on
  a #1780 class (hawk-dove lacks bidi controls, #1818), harley does not escape
  `#`, `_` or `!`, and the containment predicates disagree on `..foo`. Nothing
  holds `ts/src`'s `evidence/render.ts` to the skill rules, and six `ts/src`
  renderers have no helper.

## Action Items

- [ ] Add the corpus fixture and the shared module with its unit tests, test
      first, and register the corpus run on the skill and engine layers — owner:
      follow-up implementer — by: next hardening slice (tracked in
      [#1780](https://github.com/bop-clocktower/canary/issues/1780)).
- [ ] Migrate batgirl, ivy, dev-pipeline, hawk-dove and harley one PR each,
      stating the output diff in each — owner: follow-up implementer — by: after
      the module lands.
- [ ] Run the corpus against `evidence/render.ts` and `mutation-text.ts`, and
      audit the six `ts/src` renderers with no helper — owner: follow-up
      implementer — by: with the first migration.
- [ ] Update AGENTS.md to name the lib module as the place skill output is made
      safe — owner: follow-up implementer — by: with the module PR.

## Implemented

Implemented in [#1906](https://github.com/bop-clocktower/canary/issues/1906).
The module is
[`agents/skills/lib/hardening/`](../../../agents/skills/lib/hardening/)
(`text.mjs`, `visible.mjs`, `paths.mjs`, `errors.mjs`). It adopts the character
policy of the output-sink audit
([`docs/changes/audit-output-sinks/report.md`](../../changes/audit-output-sinks/report.md),
"Recommended character policy"). The corpus is
[`agents/skills/test/fixtures/hardening-corpus.json`](../../../agents/skills/test/fixtures/hardening-corpus.json).
`agents/skills/test/hardening-corpus.test.ts` runs it against the module, and
`ts/test/hardening-corpus.test.ts` runs it against the `ts/src` helpers, with
each known gap marked as an expected failure.

[#1966](https://github.com/bop-clocktower/canary/issues/1966) (phase 1) added
the `ts/src` port, `ts/src/core/hardening/`. It departs from decision 3 on
purpose: the CLI needed the exact policy, so the port is a copy held to the
skill module's exact bytes by the same corpus, not only to its properties, and
the two must change together. `evidence/render.ts` and `gate-result.ts`
`skippedSuffix` now use the policy too (#1993).

[#2005](https://github.com/bop-clocktower/canary/issues/2005) strips an nF ESC
sequence (ESC, intermediates 0x20-0x2F, final byte) whole in every twin and in
`runnerOutput`, with six corpus rows.

[#2011](https://github.com/bop-clocktower/canary/issues/2011) cuts an
unterminated OSC (no BEL or ST) at a line end (LF or CR) in every twin, as
`runnerOutput` already did, so it can no longer hide the lines after it; text on
its own line still goes with it. Six corpus rows pin the unterminated OSC, a
trailing lone ESC and a trailing `ESC (`.

[#2053](https://github.com/bop-clocktower/canary/issues/2053): **runner command
prefixes.** `plain` does not touch `::` or `##[`, by design, so a value that
opens a CI log line (an indented `${plain(path)}`) can still be read by the
Actions runner as a workflow command (`:::error::x`, `##[error]x`). Two helpers
now sit next to `plain` in both twins: `splitCommands` spaces every adjacent
`::` pair and every `##[` in text that is already inert, and `logLine` is
`plain` followed by `splitCommands`. The audited CI scripts route every
externally sourced value they print through `logLine`, wherever it sits on its
line, so no call site has to be reasoned about by position; a path shown with
`visible` takes `splitCommands` after it. The split runs after the character
policy, so a deleted ESC or ZWSP between the two colons cannot rejoin them.
`plainSpaced` runs `logLine` on each chunk, so a PHP frame's `Foo::bar` reads
`Foo: :bar`. `annotation()` needs neither helper: its line opens with its own
`::cmd`. The bytes are pinned for both twins by
`agents/skills/test/fixtures/runner-prefix-corpus.json`.

[#2129](https://github.com/bop-clocktower/canary/issues/2129),
[#2079](https://github.com/bop-clocktower/canary/issues/2079): **the CLIs, and
Azure Pipelines.** The runners' own parsers set the rule. GitHub's
[`ActionCommand.cs`](https://github.com/actions/runner/blob/main/src/Runner.Common/ActionCommand.cs)
takes `::cmd::` only where it opens a line, after white space, and `##[cmd]`
anywhere in one; Azure's
[`Command.cs`](https://github.com/microsoft/azure-pipelines-agent/blob/master/src/Microsoft.VisualStudio.Services.Agent/Command.cs)
takes `##vso[area.event]` anywhere, and warns on a bare `##vso`. All helpers now
split the `##vso` form too. `splitLineCommands` is the third one, for output
whose lines are final: it splits `::` only at the start of a line, so
`a.py::test_x` stays copyable. `text` and `block` use it in `ts/src`, and so
does `text` in `npm/src/inert.ts`. A skill CLI prints through
`agents/skills/lib/ci-log.mjs` instead: `logText`, `logNote` for a diagnostic,
and `logJson`, which writes the second `#` as `\u0023` so the document parses to
the same values (`ensureAscii` does this for the `canary` CLI). `annotation()`
output does not pass through `ci-log.mjs`, but its values hold no `##` command,
because Azure reads one inside an annotation as well.

## Addendum: MCP tool results (#2044, option C)

**Decided:** 2026-12-22 by the maintainer, recorded on
[#2044](https://github.com/bop-clocktower/canary/issues/2044).

MCP tool results go to an agent, not to a terminal or a Markdown renderer, and
the agent often writes the values back into code (`analyze_file` →
`write_test_file`). So the policy is not the human-output policy:

|                                                                             | Policy for MCP tool results                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository strings in **data fields** (names, paths, `manual_followups`, …) | Kept as they are, except that invisible characters are made visible with `visible` (no quotes): ESC/ANSI, C0/C1 controls other than ordinary whitespace in multi-line fields, bidi controls, zero-width characters, and Unicode tag characters (U+E0000–E007F). Each is shown as its code point, so the value stays faithful and an attack can be seen, by the agent and by the user in the tool panel. |
| The tool's own **summary prose** that quotes repository text                | Goes through `plain`.                                                                                                                                                                                                                                                                                                                                                                                   |
| Markdown escaping (`md`, `mdCode`)                                          | **Not applied.** An agent doesn't render Markdown, and escaping would corrupt identifiers (`test_user_login` → `test\_user\_login`) that the agent writes back into files.                                                                                                                                                                                                                              |
| Plain-word prompt injection                                                 | Not addressed by escaping. Structure is the defense: repository text stays in named data fields and is never interpolated into the tool's own instruction-like sentences.                                                                                                                                                                                                                               |

Rejected:

- **A.** Full `md`/`plain` escaping. It breaks code round-trips.
- **B.** Everything raw. Invisible characters would reach the agent hidden from
  the user.

**How it is applied.** One function at the response boundary,
[`ts/src/core/hardening/mcp.ts`](../../../ts/src/core/hardening/mcp.ts)
`mcpResult`, called by `toToolResult` in `ts/src/mcp-server.ts`, so every
`canary__*` tool gets it and a new tool cannot forget it. `toToolResult` also
catches a throw from the tool and returns `{"error": …}` with `isError`, since
the SDK would otherwise send the raw exception message. It walks the result
after a JSON round trip (exactly what goes on the wire): strings in arrays and
nested objects, object keys too, and leaves numbers, booleans and `null` alone.
A field's shape is chosen by its name and applies to everything under it:

- **prose**: `error`, `guidance`, and the persona resolver's `reason` and
  `warnings`. `plain`, unclamped.
- **multi-line**: `context_snippets` (`analyze_file`'s source lines) and
  `output` (`run_tests`' runner output). As data, except LF, CRLF and tab are
  kept, since they are the content. A bare CR is shown (`\x0d`).
- **data**: every other field. An unnamed field is data, so a field nobody
  listed is handled strictly, never passed raw.

No tool returns code the agent asked to write or code the tool generates:
`write_test_file` returns only `written_path`, so the content it wrote is never
echoed or altered. `visible` covers U+E0000–E007F already (`\p{C}` includes both
the assigned tag characters, `Cf`, and the unassigned gaps, `Cn`);
`ts/test/mcp-output-policy.test.ts` pins all 128.

**Known costs.** `{quote: false}` does not escape `\`, so a literal `\x1b` typed
into a name reads the same as a real ESC shown; the alternative, quoting, would
change every value. A ZWJ emoji sequence is shown split (`\u{200d}`). Two keys
that differ only by a hidden character could collapse into one.
