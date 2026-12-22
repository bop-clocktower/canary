---
status: approved
date: 2026-12-20
keywords:
  - manual-test-case
  - case-review
  - expected-result
  - duplicate-detection
  - csv-import
  - site-kit
  - canary-barda
  - advisory
inputs:
  - docs/changes/canary-qa-site/proposal.md (site kit, no-server decision)
  - docs/changes/qa-site-showcase/proposal.md (picker, deploy)
---

# Manual case review — advice while you write or upload a case

## Overview

A manual test case is only useful if someone else can run it and tell whether it
passed. Many cannot be run that way: the steps are missing, the last step says
"works as expected", or the same case exists three times under slightly
different titles. Usually nobody notices until a tester is already stuck.

This change adds a "Review cases" page to the canary site. Someone writes a case
or opens a CSV file, and sees at once what would stop a tester from running it.
The rules live in one shared module with no page code, so another tool can call
the same rules later.

### Goals

1. Show advice at the moment a person writes or uploads a manual case.
2. Keep the rules in one module that any JavaScript program can call.
3. Keep every case on the person's own computer.
4. Keep the advice quiet enough to be read: one note per problem, and no nagging
   about setup steps.

### Non-goals

- Saving cases, a server, a database or logins. The site stays static.
- Blocking anything. There is no score, no pass or fail, and no exit code.
- AI suggestions. Rules come first; AI is a separate, later piece of work.
- Excel or JSON files, and filler phrases in languages other than English.
- A command-line reviewer.
- Editing uploaded cases in the page. They are fixed where they came from.
- Changing any consumer's dashboard.

### Assumptions

- The page runs in current evergreen browsers, as the rest of the site kit does.
- Files are UTF-8, with or without a byte-order mark, or Windows-1252, which
  older Windows spreadsheets write.
- A CSV file has one header row.

## What exists already

| Need                         | Today                                                         | Gap                                   |
| ---------------------------- | ------------------------------------------------------------- | ------------------------------------- |
| A page to put this on        | `canary-barda` writes a static site (`scripts/build.mjs`)     | It writes only result pages           |
| Safe text, shared styles     | `el()` and the shared stylesheet (`lib/site-kit/panel.js`)    | None                                  |
| A strict script policy       | Pages have no inline script or style (`scripts/page.mjs`)     | No page declares a policy of its own  |
| Links to manual cases        | `@case:ABC-1` tags and tag groups                             | Canary has no format for a case       |
| CSV reading, finding repeats | Nothing in `ts/src` or `agents/skills` does either            | Both are new                          |
| Portable library code        | `lib-portability.test.ts` lints `lib/` for undeclared globals | The kit may use browser globals there |

## Decisions

| #   | Decision                                                                                                                                                               | Why                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Review happens **in the browser**, and nothing is saved.                                                                                                               | It shows advice while someone writes, keeps cases private, and keeps the site static. The cost: it cannot find a duplicate of a case it was not given.        |
| C2  | **CSV only.**                                                                                                                                                          | Every spreadsheet can write it. The kit has no runtime dependencies, so each format is a parser to write and test.                                            |
| C3  | Duplicates are **the same case, or the same title**. Same titles show the words that differ. (Changed in phase 1; it was similar wording.)                             | Similar wording was measured and does not work: lookalikes share more words than real duplicates. A quiet check that is right beats a noisy one.              |
| C4  | Only the **last step** needs an expected result.                                                                                                                       | Setup steps such as "Open the login page" are often left blank on purpose. The end of the case is where a tester must be able to decide.                      |
| C5  | The page is part of the canary site, behind `--case-review`.                                                                                                           | Same look and same deploy. A site that did not ask for it gains no page and no link.                                                                          |
| C6  | The rules live in `lib/site-kit/case-review/` and use ES builtins only.                                                                                                | `canary-barda` already copies the kit into each site, so there is no second copy step. Without browser or Node globals, any JavaScript program can call them. |
| C7  | Advice only. Every note names its case and step and says what to add.                                                                                                  | A score invites gaming and arguments (ADR 0036). A specific note can be acted on.                                                                             |
| C8  | Counts come first, and zero cases is never "no problems".                                                                                                              | An empty review is an abstention, not a pass.                                                                                                                 |
| C9  | "N/A" or "-" on a step that is **not** last counts as blank.                                                                                                           | It says the same as leaving the cell empty, which C4 allows. On the last step it is filler. "TBD" is filler anywhere, because it marks unfinished work.       |
| C10 | When a file has no expected-result column, the page says so **once**.                                                                                                  | Otherwise every case in the file would get the same note.                                                                                                     |
| C11 | Download holds the cases **written in the page**, not the uploaded ones.                                                                                               | The uploaded cases already exist in their own file. Writing them out again would lose every column the page did not read.                                     |
| C12 | Notes about something **missing** wait until the person adds the case to the list. Notes about filler and duplicates appear when they leave a field.                   | A case is always incomplete while it is being written. Telling someone their new case has no steps before they reach the steps is noise.                      |
| C13 | The page's code is split: one script the page loads, five browser files beside it, and `case-review/notes.js` for its words. (Phase 3, P7.)                            | The performance check fails a new file over 300 lines or a function over 50 lines or 10 branches. `notes.js` has no browser globals, so it is tested in Node. |
| C14 | The browser-only criteria (13, 15, 19, 21) are tested in Chromium, in the real-browser suite renamed `browser-e2e`. (Phase 3, P8.)                                     | happy-dom has no network, layout or closing tab. The suite stays path-filtered and not required (ADR 0011).                                                   |
| C15 | Written cases and an opened file are reviewed together. With no expected column, only the file's cases lose `no-final-expected`. (Phase 3, P9.)                        | Duplicates across the two are found, and written cases still get every note.                                                                                  |
| C16 | A note about several cases is shown under the case `reviewCases` files it under, the second of the group; headings use its "Case 2" or "Row 14" names. (Phase 3, P10.) | The note's text names the others, so each name can be found on the page.                                                                                      |

## Technical design

### File layout

```text
agents/skills/lib/site-kit/
  case-review/
    csv.js        text → rows
    columns.js    headers → fields, and the layout guess
    cases.js      rows → cases and unread rows; cases → CSV
    wording.js    tidying, filler, word sets
    similar.js    groups of the same case or title
    review.js     cases → advice
    notes.js      what the page says: counts, headings, the quiet line
  case-review-page.js      the page's one script: state, and the parts below
  case-review-form.js      writing and editing a case
  case-review-file.js      opening a file, and its column and layout choices
  case-review-choices.js   the column and layout controls
  case-review-advice.js    the advice, in a live region
  case-review-download.js  written cases as a CSV file

agents/skills/claude-code/canary-barda/scripts/
  page.mjs, build.mjs, jobs.mjs, sites.mjs, cli.mjs   the --case-review option
```

### The case format

```js
/**
 * @typedef {{ action: string, expected?: string }} Step
 * @typedef {{
 *   id?: string,
 *   title: string,
 *   steps: Step[],
 *   expected?: string,   // covers the whole case
 *   row?: number         // spreadsheet row where the case starts
 * }} Case
 * @typedef {{
 *   rule: 'no-steps' | 'blank-step' | 'no-final-expected'
 *       | 'filler-expected' | 'same-case' | 'same-title',
 *   cases: number[],     // positions in the input; the first is the reference
 *   step?: number,       // 1-based
 *   message: string,
 *   differs?: { first: string[], other: string[] }[]  // one per later case
 * }} Advice
 */

reviewCases(cases, { withoutExpected = false })
// → { reviewed: number, advice: Advice[] }
```

`reviewCases` never throws on incomplete cases: a missing title or an empty
steps list is input it exists to describe. A case with no title is named by its
row or position; a missing title gets no note of its own. Advice is ordered by
case, then by step.

### Rules

"Tidied" means Unicode-normalized (NFKC), lower case, spaces collapsed, and
sentence punctuation, quotes and brackets removed from the ends of each word.
Signs and symbols that carry meaning stay: "-5" is not "5", "<10" is not "10",
and "1.5" is not "15". "Blank" means empty after trimming. A row with no action
whose expected result is "N/A", "none" or only punctuation is blank too. The
last step is the last one with an action or an expected result.

| Rule                | Fires when                                                                                         | Message                                                |
| ------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `no-steps`          | No step has an action or an expected result                                                        | No steps. Add what the tester should do.               |
| `blank-step`        | A step has an expected result but no action                                                        | Step 3 has an expected result but no action.           |
| `no-final-expected` | The last step has no expected result and neither does the whole case                               | Ends without saying what should happen.                |
| `filler-expected`   | An expected result is a filler phrase, only punctuation, or only repeats an input action           | Step 2: "works" doesn't say what to look for.          |
| `same-case`         | Title, actions, step results and whole-case result all match after tidying; blank rows are skipped | Same as row 14.                                        |
| `same-title`        | The tidied titles match and the cases otherwise differ                                             | Same title as row 14. Only difference: admin / viewer. |

**One problem, one note.**

- A filler result on the last step gets `filler-expected`, not
  `no-final-expected` as well.
- A case with no steps gets `no-steps`, plus `filler-expected` only when its
  whole-case result is a filler phrase.
- With `withoutExpected`, `no-final-expected` is off, and the page shows one
  line for the file (C10).
- A case in a `same-case` group is represented by the group's first case when
  matching titles are looked for.

**Filler phrases** match the whole tidied text, never part of it: works, works
as expected, as expected, works fine, ok, okay, pass, passes, passed, success,
successful, fine, good, correct, done, yes, tbd, tbc, todo, n/a, none, same as
above, see above. "N/A", "none" and punctuation alone follow C9.

**Repeating the step** applies only when the action starts with an input verb
(click, press, tap, type, enter), the expected result uses that verb again, and
it has no meaningful word that the action lacks. "Click Save" → "Save is
clicked" is flagged. "Click Close dialog" → "Dialog closes" and "Select Blue" →
"Blue is selected" are not, because a tester can see those happen. (Narrowed
after phase 1, which flagged both.)

### Same titles

- Two cases with the same tidied title and any other difference get one
  `same-title` note. A blank title matches nothing.
- A group gets one note, however many cases are in it.
- The note for a pair lists the differing words, at most five a side, then "and
  n more". Common English words (a, the, is) are left out, and simple endings
  are trimmed so "click" and "clicked" match. Numbers and negations (not, no,
  never, without) always count. With more than one word on a side it says
  "Differences" instead of "Only difference". When the words are the same, the
  note says whether their order or only their place (another step or field)
  differs.

### Why not similar wording

The first design flagged cases that shared at least 80% of their words. Phase 1
measured it on 60 invented pairs written by an agent that had not seen the code.
On the tuning half (15 duplicates, 15 lookalikes):

| Pair                                 | Shared words |
| ------------------------------------ | ------------ |
| Duplicate, title reworded            | 0.50–0.58    |
| Duplicate, split into more steps     | 0.29–0.52    |
| Duplicate, written by someone else   | 0.02–0.09    |
| Lookalike, different role or data    | 0.40–0.68    |
| Lookalike, opposite action           | 0.55–0.73    |
| Lookalike, different number or limit | 0.58–0.81    |

The best cutoff found 9 of 15 duplicates, with 15 of its 24 notes wrong. A rough
try at synonyms and rules that skip variants found 8 of 15, with 6 of 14 wrong.
The targets were 80% found and at most 1 in 10 wrong. Variants are made by
copying a case and changing a word; duplicates are written from scratch by
someone else.

Finding reworded duplicates needs something that understands the case, so it
moves to the later AI work, **with the same two targets**. The held-out half of
the pairs has not been scored, so it can judge that work fairly.

### Reading a CSV file

1. **Bytes to text.** The page decodes UTF-8 strictly and falls back to
   Windows-1252, saying so. Text that starts like an Excel file gets "This looks
   like an Excel file. Save it as CSV first."
2. **Text to rows.** Comma, semicolon or tab, chosen from the header row. A
   first line such as `sep=;` names it. Quoted cells may hold separators,
   doubled quotes and line breaks. A quote that never closes, or text straight
   after a closing quote, is an error naming the row: either would silently join
   cells.
3. **Headers to fields.** Common names are recognised for the title, steps,
   expected result, ID, step number and whole-case result; `columns.js` has the
   list. "Step" is the steps column only when no better one exists: beside
   "Action" it is the step number. A column whose cells are all plain numbers is
   never the steps. A "No" or "#" column that goes up at each new title numbers
   the cases, so it is read as the ID. The header row is the first of the top
   ten rows that names a title and steps; rows above it are listed as unread.
   Every choice can be changed. Title and steps are required. Expected can be
   set to "not in this file" (C10).
4. **Layout.** The page guesses, shows the guess with the first three cases as
   read, and lets the person switch:
   - **One row per case** when most steps cells hold steps numbered from 1.
   - **One row per step** when there is a step number column, or when a row with
     a step has a blank ID and title under a case. Also when titles repeat,
     unless most steps cells hold several steps: then it is the same case pasted
     twice. A new case starts at a new ID or title (ignoring spaces at the
     ends), at a title row with no step of its own, or where the step number is
     1 or 0 and not higher than the one before.
   - **One row per case** otherwise. The steps cell is split one item a line
     when every line is numbered or bulleted ("1.", "2)", "-", "Step 2:"),
     whatever the numbers; else on numbering that counts up from 1; else on line
     breaks. The expected cell is split the same way. If the two counts match
     they are paired. Otherwise the whole cell is the result for the whole case,
     so notes about it name the case and not a step.
5. **Unread rows.** A row that belongs to no case is listed with its number and
   reason, including a row with text only in columns that are not read. Blank
   rows are only counted. Rows in cases, unread rows and blank rows add up to
   the rows in the file, not counting the header.

**Known wrong guess:** two one-step cases in a row with the same title, no ID
and no step number look like two steps of one case, and are read as one. That is
why the page shows its guess.

**Limit:** 5,000 cases. A larger file is refused with its count, never partly
reviewed. Measured in phase 2: 5,000 ten-step cases are read and reviewed in
about half a second. Files over 20 MB are refused before they are read.

### The page

`canary-barda --case-review` writes `case-review/index.html` at the top of the
output. It loads `../kit/case-review-page.js`, and every page in the build gets
a "Review cases" link. With `--sites` there is one review page, at the top, and
the slug `case-review` is refused. Without the option that slug stays usable, so
no existing build breaks.

The page has three parts: **write a case**, **open a file**, and **advice**.

- **Writing.** Title, optional ID, steps with an action and an expected result,
  and an optional result for the whole case. "Add case" puts it in the list
  whatever the advice says. Cases written here can be edited and removed.
- **Comparing.** A written case is compared with the other written cases and
  with the opened file, if there is one.
- **Advice.** First the counts ("42 cases reviewed, 3 rows couldn't be read"),
  then notes grouped by case, ten cases at a time using the kit's existing list
  helper. With no notes it says "42 cases reviewed. No notes from 6 checks."
- **Leaving.** The browser asks before closing the tab while written cases have
  not been downloaded. Clicking download counts as saved, even if the save is
  then cancelled.
- **Links.** Every page links to the review page relatively: `case-review/` from
  the top of the build, `../case-review/` from a site under `--sites`, and the
  review page links back with `../`. (Phase 3, P12.)

**Download** is a link to a `blob:` address made in the page, which is not a
request (phase 3, P11). It writes one row per step: ID, Title, Step, Action,
Expected result, Case expected result. A case with no steps gets one row with
step number 0, which always starts a new case when read. A cell that a
spreadsheet would run as a formula (it starts with `=`, `+`, `-`, `@`, their
full-width forms, a tab, a carriage return or a line feed) gets a leading
apostrophe, and so does a cell that already starts with an apostrophe and one of
those. Reading a file with the download's own header row removes exactly one;
other files keep their apostrophes.

### Privacy and safety

The page carries its own policy in a `<meta>` tag:

```text
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'
```

The browser then refuses any connection the page's code tries to open (fetch,
XHR, WebSocket, beacon). A load from the page's own host, such as an image or
`import()`, and a navigation are not connections; the page's code makes none,
and a test refuses the names that would (`site-kit-rules.test.ts`). The page
uses no cookies and no browser storage. Case text reaches the page only as text
nodes through `el()`, never as HTML.

## Alternatives considered

- **A separate small site for the page.** Works for teams with no results to
  show, but is a second thing to build, deploy and find.
- **A command-line reviewer first.** Quickest to build, but gives no advice
  while writing, which is the point.
- **A server with saved cases.** Would find duplicates among every case, but
  reverses the no-server decision and stores other people's data.
- **Cases as files in the repo, reviewed by the daily build.** No advice while
  writing, and everything on the public site is public.

## Risks

- **Reworded duplicates are not found.** The page says what the check covers, so
  that silence is not read as "no duplicates".
- **A made-up set does not prove accuracy on real cases.** The maintainer tries
  the page on a real export after phase 3. That file is never committed: this
  repository is public.
- **Ratchets.** The performance and entropy checks have little or no headroom.
  New modules keep their import counts low and are declared as entry points
  where needed. No baseline or ceiling is raised.

## Integration points

### Entry points

- `canary-barda`: the `--case-review` option.
- `canary-test-cli/case-review`: a new package export for `reviewCases`, with
  types. The package lists its entry points by name, so without this no other
  program can import the rules. It follows the existing `./project-shapes`
  export.
- `lib/site-kit/case-review-page.js`: the page's script.

### Registrations required

- `npm/package.json` `exports`: `./case-review`, plus a hand-written type file.
- `harness.config.json`: `case-review-page.js` in both `entryPoints` arrays.
- `lib-portability.test.ts`: lint `case-review/` with no globals declared, and
  add the new files to the known lists.
- `.github/workflows/site-deploy.yml`: phase 4 only. The file arrives with
  [#1879].

### Documentation updates

- `canary-barda/SKILL.md`: the option, the output and the reserved slug.
- `docs/wiki/QA-Site.md`: a "Reviewing manual test cases" section (phase 3;
  [#1879] merged first).
- `docs/wiki/For-Manual-Testers.md`: how to review cases, and what each note
  means.
- `CHANGELOG.md`.

### Architectural decisions

- **One ADR: manual case review is local, advisory and has one rule set** (C1,
  C6, C7). Other tools will call these rules, so what they promise needs a
  record outside this spec.

### Knowledge impact

- Concepts: _manual case_, _filler expected result_, _same case_, _same title_,
  _case review_.

## Success criteria

Rules:

- **1.** Each of the six rules shall have tests for cases that get a note and
  for close neighbours that do not, including every example in this spec. "Enter
  -5" and "Enter 5" shall never be the same case.
- **2.** When a last step's expected result is "TBD", the case shall get exactly
  one note about it.
- **3.** When two cases share a title and differ only in admin and viewer, the
  note shall read "Only difference: admin / viewer".
- **4.** When ten cases share the first one's title, the review shall give one
  note, not one per pair.
- **5.** `case-review/` shall lint clean with no browser or Node globals
  declared, and its tests shall run in plain Node. A program that installs the
  packed npm package shall be able to import `canary-test-cli/case-review` and
  call `reviewCases`.
- **6.** None of the 30 labelled lookalikes shall get a duplicate note. Given
  the same title, each shall get `same-title` and none `same-case`.

Reading files:

- **7.** The same cases in either layout shall get the same advice, when results
  are numbered like the steps they belong to.
- **8.** Rows in cases, unread rows and blank rows shall add up to the rows in
  the file.
- **9.** An empty file, a headers-only file, an `.xlsx`, an unclosed quote and a
  file over the limit shall each get their own message. None shall say or imply
  that no problems were found.
- **10.** A downloaded file opened again shall give equal cases and equal
  advice, including whole-case results, cells that start with `=`, and a case
  with no steps.
- **11.** A file with no expected-result column shall get one line saying so,
  and no `no-final-expected` notes.
- **12.** A full review of 5,000 cases shall finish within two seconds on the
  development machine, or the limit shall be lowered until it does.

Page:

- **13.** In a real browser, after the page has loaded, writing a case, opening
  a file and downloading shall make no network request.
- **14.** A case containing `<script>` or `<img onerror>` shall show it as text,
  and nothing shall run.
- **15.** Every action shall work by keyboard. New advice shall appear in a live
  region that existed before it. The page shall not scroll sideways at 390px.
- **16.** While a new case is being written, no note about missing steps or
  results shall show until "Add case" is pressed.
- **17.** Without `--case-review`, the output shall have no review page and no
  link to one, and its pages shall be identical to those built before this
  change.
- **18.** With `--sites --case-review`, a site with the slug `case-review` shall
  be refused and nothing shall be built.
- **19.** When the person leaves a field holding a filler result, or one that
  makes the case match another, the note shall appear without pressing "Add
  case".
- **20.** With no notes, the page shall state how many cases were reviewed and
  how many checks ran, and that reworded duplicates are not looked for. With
  zero cases, it shall say nothing was reviewed.
- **21.** When written cases have not been downloaded, closing the tab shall ask
  first.

## Implementation order

One pull request per phase, tests first, each reviewed independently and merged
one at a time.

| Phase | What                                                         | Criteria     | Useful on its own                         |
| ----- | ------------------------------------------------------------ | ------------ | ----------------------------------------- |
| 1     | The rules, the labelled pairs, the package export, the ADR   | 1–6          | Yes: any program can call them            |
| 2     | CSV reading, columns, layouts, download, the confirmed limit | 7–12         | Yes, with phase 1: a file can be reviewed |
| 3     | The page, `--case-review`, docs                              | 13–21        | Yes: runs locally                         |
| 4     | The option turned on in canary's own site workflow           | Page is live | Needs [#1879] merged and its secrets set  |

Between phases 3 and 4 the maintainer tries a real export. Noisy rules are tuned
before the page goes public.

[#1879]: https://github.com/bop-clocktower/canary/pull/1879
