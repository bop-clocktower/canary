---
name: canary-barda
description:
  QA site builder. Turns a validated canary.site/1 feed (from canary-starling)
  into a self-contained static site — index.html, site.json and the site kit's
  panels — that runs under a strict `script-src 'self'` CSP. An invalid feed
  builds nothing; a feed with zero runs still builds but reports ABSTAINED.
  Writes only, never deploys.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Barda

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

`canary-starling` writes the feed; `canary-barda` turns it into a page. The
panels follow a reader's questions:

| Question                            | Panel                                     |
| ----------------------------------- | ----------------------------------------- |
| Did the tests pass?                 | the band at the top of the page           |
| What needs attention?               | needs attention                           |
| How is each suite?                  | suites: recent runs, failed tests, target |
| What is tested?                     | features tested by level, tests by tag    |
| What is unreliable or switched off? | flaky and skipped tests                   |
| How good are the tests?             | test quality                              |
| What does this project not measure? | not measured, or only partly              |

The band is yellow only when the project declares its suites and every one has a
current run that passed. It is red when at least one failed, and gray for
everything else: no declared list, or a suite with no current result. The words
always say what the color says.

Every panel says what it could not show instead of rendering an empty "all
clear". A suite whose latest run is dark, cancelled or missing shards adds
nothing to the feature and tag counts, and is named. "Tests by tag" is on the
page only when the project configures `tagGroups`. Lists show ten rows, then a
control with the full count.

## What this is not

- **Not a deployer.** It writes a directory. Publishing it is the site
  workflow's job.
- **Not a feed composer.** It reads one `canary.site/1` file; build it with
  `canary-starling`.
- **Not a dashboard server.** No server, database or auth: the output is static
  files.

## Invocation

```bash
canary skills run canary-barda -- \
  --feed site/site.json --out site-out --title "Canary QA"

# Usage and the full flag list (exits 0):
canary skills run canary-barda -- --help
```

| Flag            | Default                | Meaning                                                    |
| --------------- | ---------------------- | ---------------------------------------------------------- |
| `--feed`        | this or `--sites`      | a `canary.site/1` feed; validated before use               |
| `--sites`       | this or `--feed`       | a JSON list of sites; builds a picker and one site each    |
| `--out`         | required               | a new or empty directory to build into                     |
| `--title`       | `QA site` / `QA sites` | page title and heading                                     |
| `--home`        | no link                | where the logo on every page links: `/` or an http(s) URL  |
| `--strict`      | off                    | exit 3 when a feed carries zero runs                       |
| `--case-review` | off                    | add a "Review cases" page and a link to it from every page |

## Output

```text
site-out/
  index.html      every panel, no inline script or style
  site.json       the feed, as validated
  kit/            canary-site.js, panels/ and the modules they share, tokens.css, page.css, mark.png, fonts/
```

Serve the directory from any static host. `index.html` declares the feed with
`<meta name="canary-feed" content="site.json">`; `kit/canary-site.js` loads it.

### Several sites

```json
[
  { "slug": "shop", "title": "Shop", "feed": "shop.site.json" },
  { "slug": "demo", "title": "Demo shop", "feed": "demo.site.json" }
]
```

`--sites` writes a picker (`index.html`, `sites.json`, `kit/`) and a complete
site in each `<slug>/`. A slug is lowercase letters, digits and hyphens, unique,
and not `kit`; a feed path is relative to the list. The picker has a colored
band per site (did its suites pass, how old the results are, what was not
measured) and the reporting standard with one column per site. One invalid feed
builds nothing, and the error names it.

`"unlisted": true` on a site builds it at its address but leaves it off the
picker, and asks search engines to skip it. Anyone with the address can still
open it, so it is not a way to keep results private.

A feed with `sample: true` puts a "Sample data" banner on its page and a label
on its band. The feed carries the flag, so a copy keeps it.

### The review page

`--case-review` adds `case-review/index.html`, which loads
`kit/case-review-page.js` from the top of the build, and a "Review cases" link
on every page. There a person writes manual test cases or opens a CSV file and
gets advice on missing steps, missing or vague expected results, and repeated
cases. It is advice only, with no score (ADR 0054).

Nothing typed or opened leaves the computer. The page declares its own policy
(`default-src 'none'`, `connect-src 'none'`), which refuses every connection.
Loads from the same host and navigation are outside that policy, so the page's
code makes none, and `site-kit-rules.test.ts` refuses the names that would. It
uses no cookies or storage, shows case text only as text, and makes the download
in the page.

With `--sites` there is one review page, at the top, and the slug `case-review`
is refused. Without the option that slug is an ordinary site, and every page is
exactly what it was before the option existed.

## Honest degradation

- **Invalid or unparseable feed:** nothing is written (exit 1), and every
  validation error is printed.
- **Non-empty `--out`:** refused (exit 1). Barda never overwrites a file it did
  not write. An `--out` inside the site kit itself is refused too.
- **A build that fails part-way** (disk full, permissions): barda removes what
  it wrote before exiting 1, so the same command can simply be re-run.
- **Opened from `file://`, or `kit/` not deployed:** the kit cannot run, and
  each panel shows a line saying so instead of an empty box.
- **Zero runs:** the site builds, every run panel abstains on the page, and the
  CLI prints `ABSTAINED` (exit 3 under `--strict`).
- **On the page:** a panel that cannot show something says why, in text, inside
  a live region. No panel shows a composite score (ADR 0036).

## Theming

Panels read only the custom properties in `kit/tokens.css`. Redefine them on
`:root` (or set `data-theme="dark"` / `"light"`) to re-theme. The state colors
(`--canary-ok`, `-fail`, `-warn`, `-dark`) are used for text, so keep them
readable on `--canary-page`. Each answer has a band color and a text color for
it (`--canary-band-pass` / `--canary-on-band-pass`, and the same for `-fail` and
`-unproven`); redefine those together, and `--canary-band-fail-ring` with the
failing pair. `--canary-page` follows `--canary-bg` unless set. Embedding panels
in an existing site is `canary-vixen`'s job (phase 4).
