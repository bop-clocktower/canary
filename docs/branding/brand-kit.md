# Canary Brand Kit

**Describe it. Canary tests it.**

Canary is named for Black Canary, the hero whose sonic scream shatters whatever
is hiding. Our mascot, **Dinah**, is a small bird with a very loud voice: her
rings are that cry, sent out through your code to find what's broken. The rings
change colour with the result.

Dinah is our own character: a round yellow bird with a feathered crest, a
knotted black domino mask, eyelashes, a cream chest and feathered wings, always
on a dark app tile inside a clock-dial ring. Keep her that way: no costume,
likeness or logo from any comic, game or film.

## Source art and the generator

The art is painted, and the masters are the design. They live in
[`source/`](source/) (JPEG, 1024 px, a rounded tile on white): `mood-*` for
Dinah's moods, `char-*` for skill and character icons, `banner-*` for the wide
banners. To change a picture, replace its master with new art; never edit a
derived file.

Every derived file comes from
[`scripts/brand-assets.mjs`](../../scripts/brand-assets.mjs). It cuts each tile
out of its white background, masks the rounded corners to transparent and
resizes; it never redraws.

```sh
NODE_PATH=<a node_modules that has sharp> node scripts/brand-assets.mjs
```

Without `sharp` it writes nothing and exits 2.

| Output                         | Size   | From                                   |
| ------------------------------ | ------ | -------------------------------------- |
| `mascot/canary-<mood>.png`     | 512 px | `source/mood-<mood>.jpg`               |
| `mascot/moods.png`             | sheet  | all seven moods in a row               |
| `characters/<name>.png`        | 512 px | `source/char-<name>.jpg`               |
| `emoji/<emoji>.png`            | 128 px | the moods (see `emoji/EMOJI.md`)       |
| `docs/assets/icon.png`         | 512 px | watching: app icon                     |
| `docs/assets/favicon.png`, kit | 64 px  | a crop of the watching head: the whole |
| `mark.png`                     |        | tile is unreadable below about 48 px   |

## Pages and templates

- [`brand-system.html`](brand-system.html): this guide as a page, with every
  mood, character, colour and type sample. Open it from a checkout; it needs no
  network.
- [`slide-template.html`](slide-template.html): a four-slide starter deck. Arrow
  keys move, `F` is full screen.
- [`banner-template.html`](banner-template.html): the source of
  `banner-ship.png`, `banner-incident.png` and `banner-heads-up.png` (924x540,
  shot at 2x). Pick one with `?kind=ship|incident|heads-up` and edit the text in
  the page.
- [`readme-banner-template.html`](readme-banner-template.html): the README
  header (`docs/assets/readme-banner.jpg`) and the GitHub social preview
  (`docs/assets/social-preview.jpg`, `?size=social`). The text is set in the
  brand fonts over `source/banner-readme.jpg`, so it stays accurate and
  editable.

## Mascot moods

Seven moods that mirror what Canary is doing.

| Mood      | Means                   | Ring colour | Source art               |
| --------- | ----------------------- | ----------- | ------------------------ |
| Watching  | tests running, the logo | Canary      | wings open, ready        |
| All clear | tests passed            | Pass        | thumbs up, green shield  |
| Cry       | tests failed            | Alert       | screeching at red alerts |
| Uh oh     | flaky or unstable       | Flaky       | sweat drop, hourglass    |
| Dashing   | running fast, parallel  | Working     | flying, speed trail      |
| Locked on | targeting a test or fix | Working     | wing on a code target    |
| Napping   | paused or idle          | Idle        | eyes closed, z's         |

![Dinah's seven moods](mascot/moods.png)

At Slack's inline emoji size (about 22 px) only the ring colour survives, so
Watching and Uh oh look alike, as do Dashing and Locked on. Messages always put
words next to the emoji; don't rely on the emoji alone.

## Skill and character icons

Some skills have their own icon in [`characters/`](characters/).

| Icon              | Skill                |
| ----------------- | -------------------- |
| `canary-cry.png`  | `canary-cry`         |
| `blackhawk.png`   | `canary-blackhawk`   |
| `katana.png`      | `canary-katana`      |
| `guardian.png`    | `canary-pr-guardian` |
| `cassandra.png`   | `canary-cassandra`   |
| `oracle.png`      | none yet             |
| `huntress.png`    | none yet             |
| `black-alice.png` | none yet             |

The roster banner, [`source/banner-roster.jpg`](source/banner-roster.jpg), puts
them all together. The supporting cast are birds of our own; keep them clear of
any comic character's costume or likeness (Guardian dropped a bat cowl for this
reason).

## Logo

One bird, one wordmark. The primary icon is Dinah watching
(`mascot/canary-watching.png`, `docs/assets/icon.png`); below 48 px use the head
crop (`docs/assets/favicon.png`, the QA site's `mark.png`). The wordmark is
"Canary" in Montserrat Bold: charcoal on Paper, or charcoal on Canary yellow.

- Keep clear space equal to the width of Dinah's mask on every side.
- Never stretch the icon, recolour the bird, or put it on a busy photo.
- Smallest size: 16 px for the head crop, 48 px for the full tile.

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
| Working  | `#4CC9DD` | in progress: dashing and locked-on rings        |

Pass, Alert, Flaky and Working are fills, rings and text on dark. They are too
light for text on Paper or white (Pass is 1.98:1), so light surfaces use the
darker text shades in the QA site's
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
