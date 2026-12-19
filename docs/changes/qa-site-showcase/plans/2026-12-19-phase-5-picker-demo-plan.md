# Plan: QA site showcase, phase 5 — picker, demo feed and banner

Issue: [#1151](https://github.com/bop-clocktower/canary/issues/1151) · Spec:
[proposal.md](../proposal.md), phase 5 · Date: 2026-12-19 · Criteria 17–21, 30 ·
one pull request

## Goal

Several projects in one build, and a labelled demo that shows every state, so
the showcase can be opened locally before anything is deployed.

## Planning decisions

| #   | Decision                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | A feed path in the `--sites` list is relative to the list, not to the shell. The list then works from any directory.                                                                 |
| P2  | Feed paths may leave the list's directory. Whoever writes the list already chooses what `--feed` reads, and a file that is not a valid feed builds nothing.                          |
| P3  | `sites.json` carries its own contract name, `canary.sites/1`. It is the picker's file, not a feed, and the picker refuses anything else.                                             |
| P4  | The trimmed feed keeps each suite's latest run with all its shards, and the measures. The card can then use the panels' own rules.                                                   |
| P5  | The banner is text in the page, not a panel, so it shows even if the script does not run.                                                                                            |
| P6  | `scripts/lib/demo-shop.mjs` holds the shop and `scripts/demo-feed.mjs` the command. Both stay out of the npm package.                                                                |
| P7  | The npm build writes `agents/skills/lib/package.json` with `"type": "module"`. The builder now imports kit `.js` files under Node, and Node before 22.7 would read them as CommonJS. |

## Tasks

1. `site-card.js`, `picker.js`; state names shared from `standard.js`.
2. `sites.mjs`, `buildSites`, `--sites`; the banner and the link back.
3. The demo shop and its command (criteria 19, 20).
4. Browser check of the picker and both sites (criterion 21); docs.

## After review

An independent review asked for changes. Fixed, each with a test:

- A card could look better than its site. It now turns red and names the suite
  for any current run with a failure in it: with no declared suites, with a run
  that says `passed` over failed tests, and with a run that did not finish.
  "Suites passing" on every page stops counting such a `passed` run.
- A card says when measures or per-test results are missing, and names the scope
  when a feed has more than one.
- A failed build removes only the names it writes, not whatever is in `out`.
- `demo-feed --now` takes real UTC dates only.
- The comparison table says why an item is only partly reported.
- Long titles wrap, a feed with a byte order mark is read, and the zero-runs
  message names the sites that did build.

Left as it is: a card does not mention a critical quality measure. The spec's
card (S9) has no measures on it; the site behind the card shows them.
