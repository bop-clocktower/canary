# Canary Slack Emoji

Status emoji for Canary's reports: Dinah, the Canary mascot, in the mood that
matches the result. The ring colour is the verdict, so the emoji alone tells you
how the run went.

Each file is a **128 x 128** PNG of a rounded charcoal tile with transparent
corners (it reads on light and dark Slack themes), well under Slack's 128 KB
limit. They are cut from the painted masters in [`../source/`](../source/) by
[`scripts/brand-assets.mjs`](../../../scripts/brand-assets.mjs). Don't edit
these PNGs by hand.

## Legend

| Emoji                | Mood      | Means                                   | Ring colour       | File                   |
| -------------------- | --------- | --------------------------------------- | ----------------- | ---------------------- |
| `:canary:`           | Watching  | brand, tests running                    | Canary `#F7C325`  | `canary.png`           |
| `:canary-pass:`      | All clear | passed                                  | Pass `#2FD27A`    | `canary-pass.png`      |
| `:canary-cry:`       | Cry       | failed                                  | Alert `#E5484D`   | `canary-cry.png`       |
| `:canary-flaky:`     | Uh oh     | flaky, abstained or an error            | Flaky `#F59E2B`   | `canary-flaky.png`     |
| `:canary-running:`   | Dashing   | in progress, parallel                   | Working `#4CC9DD` | `canary-running.png`   |
| `:canary-locked-on:` | Locked on | targeting a test or fix                 | Working `#4CC9DD` | `canary-locked-on.png` |
| `:canary-skip:`      | Napping   | nothing to test, skipped or quarantined | Idle `#8C8C94`    | `canary-skip.png`      |

The names are stable: anything that posts `:canary-pass:` keeps working when the
art changes.

## Uploading to Slack

Workspace, then _Customize_, then _Emoji_, then _Add Emoji_. Upload each file
and name it with the filename minus its extension (for example `canary-pass`).
Re-uploading an existing name needs the old emoji removed first.
