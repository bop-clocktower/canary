# Canary Brand Kit

**Describe it. Canary tests it.**

Canary is named for Black Canary, the hero whose sonic scream shatters whatever
is hiding. Our mascot, **Dinah**, is a small bird with a very loud voice: her
rings are that cry, sent out through your code to find what's broken. The rings
change colour with the result.

Dinah is an original design (round body, two-point crest, domino mask). Keep her
that way: no costume, likeness or logo from any comic, game or film.

Every mascot file comes from one generator,
[`scripts/brand-mascot.mjs`](../../scripts/brand-mascot.mjs). Change the bird
there and regenerate; never hand-edit a generated SVG or PNG.

```sh
NODE_PATH=<a node_modules that has sharp> node scripts/brand-mascot.mjs
```

Without `sharp` it writes the SVGs only, lists every PNG it did not refresh and
exits 2, so a stale raster is never silent.

## Pages and templates

- [`brand-system.html`](brand-system.html): this guide as a page, with every
  mood, colour and type sample. Open it from a checkout; it needs no network.
- [`slide-template.html`](slide-template.html): a four-slide starter deck. Arrow
  keys move, `F` is full screen.
- [`banner-template.html`](banner-template.html): the source of
  `banner-ship.png`, `banner-incident.png` and `banner-heads-up.png` (924x540,
  shot at 2x). Pick one with `?kind=ship|incident|heads-up` and edit the text in
  the page.

## Mascot moods

Seven moods that mirror what Canary is doing. Sources and 1024 px PNGs are in
[`mascot/`](mascot/); the Slack emoji are in [`emoji/`](emoji/).

| Mood      | Means                   | Ring colour | Body                               |
| --------- | ----------------------- | ----------- | ---------------------------------- |
| Watching  | tests running           | Canary      | head tilted, one wing on her hip   |
| All clear | tests passed            | Pass        | hops, wings up, sparkles           |
| Cry       | tests failed            | Alert       | sonic scream; rings leave her beak |
| Uh oh     | flaky or unstable       | Flaky       | wings to her cheeks, knees knocked |
| Dashing   | running fast, parallel  | Canary      | flying, speed lines                |
| Locked on | targeting a test or fix | Canary      | wing pointed at a target           |
| Napping   | paused or idle          | Idle        | grey, slumped, z's                 |

![Dinah's seven moods](mascot/moods.svg)

## Logo

One bird, one wordmark. The primary icon is Dinah watching, on charcoal
(`mascot/canary-watching.svg`; also `docs/assets/icon-gold.svg`, the favicon and
the QA site's `mark.svg`). The wordmark is "Canary" in Montserrat Bold: charcoal
on Paper, or charcoal on Canary yellow.

- Keep clear space equal to the width of Dinah's mask on every side.
- Never stretch the icon, recolour the bird, or put it on a busy photo. The one
  exception is Napping, which is grey by design.
- Smallest size: 32 px.

## Colour

Yellow leads. Green and red report. Rule of thumb: charcoal 60%, paper 25%,
canary 10%, status colours only when something is happening.

| Token    | Hex       | Use                                             |
| -------- | --------- | ----------------------------------------------- |
| Canary   | `#F7C325` | brand colour: the bird, highlights, key actions |
| Charcoal | `#121214` | primary ground for product and icons            |
| Paper    | `#F6F3EA` | light ground, and text on dark                  |
| Pass     | `#2FD27A` | tests passed, healthy                           |
| Alert    | `#E5484D` | tests failed, urgent                            |
| Flaky    | `#F59E2B` | flaky or unstable                               |
| Idle     | `#8C8C94` | paused, asleep, secondary text                  |

Pass, Alert and Flaky are fills, rings and text on dark. They are too light for
text on Paper or white (Pass is 1.98:1), so light surfaces use the darker text
shades in the QA site's
[`tokens.css`](../../agents/skills/lib/site-kit/tokens.css), all at least 4.5:1.

## Type

Friendly, but precise.

- **Montserrat Bold**: headlines, the wordmark, big numbers. Tight tracking,
  never all caps.
- **Inter Regular and Semibold**: body copy, UI, reports and labels. Small-caps
  labels get +0.14em letter spacing.

Both are SIL OFL 1.1. The QA site bundles them in
`agents/skills/lib/site-kit/fonts/` so a page needs no network.

## Voice

Sharp-eyed and a little cheeky.

| Principle            | Say this                                        | Not this                                        |
| -------------------- | ----------------------------------------------- | ----------------------------------------------- |
| Alert, not alarmist  | "2 tests failed on checkout. Here's why."       | "CRITICAL FAILURE!!!"                           |
| Plain, not jargon    | "Your login test is flaky. Want me to heal it?" | "Nondeterministic assertion variance detected." |
| Playful, never silly | "All 14 tests pass. Ready for CI."              | "Yay! Everything's super awesome!"              |

## Badges

Shields.io badges in brand colours. Spaces in a label or message become `_`.

<!-- markdownlint-disable MD013 -->

![node](https://img.shields.io/badge/node-22+-F6F3EA?style=flat-square&labelColor=121214&color=2E2E34)
![tests](https://img.shields.io/badge/tests-passing-2FD27A?style=flat-square&labelColor=121214&color=121214&logoColor=2FD27A)
![frameworks](https://img.shields.io/badge/playwright_·_vitest_·_pytest-F7C325?style=flat-square&labelColor=DDA00F&color=F7C325)

<!-- markdownlint-enable MD013 -->

```text
https://img.shields.io/badge/{label}-{message}-{color}?style=flat-square&labelColor={labelColor}
```
