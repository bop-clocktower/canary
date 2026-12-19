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
