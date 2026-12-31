# Harness dependency surface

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
[arch baseline semantics](../knowledge/gates/arch-baseline-semantics.md).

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
[arch-baseline-semantics](../knowledge/gates/arch-baseline-semantics.md).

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
the bare command. It needs the harness CLI on `PATH`
(`npm install -g @harness-engineering/cli`); a bare `npx harness` would fetch an
unrelated npm package (#1948).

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
[`scripts/schedule-staleness.mjs`](../../scripts/schedule-staleness.mjs) fails
when a workflow's last `schedule` run is older than its window. It abstains
(exit 3) when there is no run on record, or when the API fails. It runs from
`schedule-watchdog.yml` on push to `main`, which does not go through the
scheduler. A new cron must be added to that workflow's list;
`ts/test/schedule-staleness.test.ts` fails if one is missing.

**CI timings go to Honeycomb.** `ci-traces.yml` runs after each finished run of
PR Guardian, PR Guardian (merge queue), Harness Checks and Quality & Integrity.
[`scripts/ci-trace-export.mjs`](../../scripts/ci-trace-export.mjs) sends that run
as one trace in the `canary-ci` dataset: the run, its jobs, and their steps, with
names, timings, results, branch and SHA. It sends no commit messages, names or
emails. Each watched run costs one extra short run. The workflow is not a
required check, so a Honeycomb outage blocks no PR. It exits 3 when there was
nothing it could send, and 1 when Honeycomb refused. To see exactly what would be
sent, with no key:

```bash
node scripts/ci-trace-export.mjs --repo bop-clocktower/canary --dry-run <run-id>
```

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
