# Plan: Manual case review, phase 3 — the page

**Date:** 2026-12-21 | **Spec:** `docs/changes/case-review/proposal.md` |
**Issue:** #1884 | **Tasks:** 14 | **Integration Tier:** medium

## Goal

`canary-barda --case-review` adds a "Review cases" page to the site. On it a
person writes cases or opens a CSV file and sees the advice from phases 1 and 2,
and nothing they type or open leaves their computer. Without the option, every
page is byte for byte what it is today.

## Decisions approved with this plan

The maintainer chose the first two on 2026-12-21. Approving the plan approves
the rest, and task 13 writes them into the spec.

| #   | The spec says                                        | Problem                                                                                                                | This plan                                                                                                                                                                                         |
| --- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P7  | One file, `case-review-page.js`, touches the browser | About 600 lines. The performance check fails any new file over 300 lines and any function over 50 lines or 10 branches | `case-review-page.js` stays the one script the page loads. It imports five browser files beside it. The wording of counts and notes goes in `case-review/notes.js`, which uses no browser globals |
| P8  | Criteria 13, 15, 19 and 21 hold "in a real browser"  | The page tests use happy-dom, which has no network, no layout and no closing tab                                       | A Chromium test in the existing real-browser suite, renamed from `cry-e2e` to `browser-e2e` because it is no longer only canary-cry's. It stays path-filtered and not required (ADR 0011)         |
| P9  | A written case is compared with the opened file      | Reviewing both together would give every case from a file with no expected-result column a `no-final-expected` note    | Both are reviewed together, so duplicates across them are found. When the file has no such column, those notes are dropped for its cases only, never for written ones                             |
| P10 | Notes are grouped by case                            | A same-case note covers several cases                                                                                  | It is shown under the case `reviewCases` files it under (the second of the group), as phase 1 decided. Its text names the others                                                                  |
| P11 | Download writes the cases                            | The page's policy refuses every request                                                                                | Download is a link to a `blob:` address made in the page. That is not a request, and the browser test proves it (criterion 13)                                                                    |
| P12 | Every page in the build gets a "Review cases" link   | Pages sit at different depths                                                                                          | The link is relative: `case-review/` from the top, `../case-review/` from a site under `--sites`. The review page links back with `../`                                                           |

**Not changed:** the six rules, the CSV reader, the 5,000-case limit and the 20
MB file limit.

## Observable truths

1. In Chromium, after the page has loaded, writing a case, opening a file and
   downloading make no network request. (Criterion 13)
2. A case titled `<script>alert(1)</script>` or `<img src=x onerror=alert(1)>`
   shows that text, and no script runs and no image loads. (14)
3. Every action works by keyboard. New advice lands in a live region that
   existed before it. At 390px wide the page does not scroll sideways. (15)
4. While a new case is being written, no `no-steps`, `blank-step` or
   `no-final-expected` note shows until "Add case" is pressed. (16)
5. A build without `--case-review` writes every `index.html` with the same bytes
   as `main` before this change, and the same files outside `kit/`. The kit
   gains the page's seven script files, which no page without the option loads.
   (17)
6. `--sites --case-review` with a site slugged `case-review` exits 1 and writes
   nothing. (18)
7. Leaving a field that holds "works as expected", or a title that matches
   another case, shows that note without pressing "Add case". (19)
8. With no notes the page says "N cases reviewed. No notes from 6 checks." and
   that reworded duplicates are not looked for. With zero cases it says nothing
   was reviewed. (20)
9. While written cases have not been downloaded, closing the tab asks first.
   (21)
10. A file that is not valid UTF-8 is read as Windows-1252, and the page says
    so. A file over 20 MB is refused before it is read.
11. When `readCases` cannot find the title or steps column, the page asks for
    it. The layout guess is shown with the first three cases as read, and can be
    switched.

## File map

```text
CREATE agents/skills/lib/site-kit/case-review/notes.js
CREATE agents/skills/lib/site-kit/case-review-page.js
CREATE agents/skills/lib/site-kit/case-review-form.js
CREATE agents/skills/lib/site-kit/case-review-file.js
CREATE agents/skills/lib/site-kit/case-review-choices.js
CREATE agents/skills/lib/site-kit/case-review-advice.js
CREATE agents/skills/lib/site-kit/case-review-download.js
MODIFY agents/skills/lib/site-kit/page.css            the page's layout, tokens only
MODIFY agents/skills/claude-code/canary-barda/scripts/page.mjs
MODIFY agents/skills/claude-code/canary-barda/scripts/build.mjs
MODIFY agents/skills/claude-code/canary-barda/scripts/jobs.mjs
MODIFY agents/skills/claude-code/canary-barda/scripts/sites.mjs
MODIFY agents/skills/claude-code/canary-barda/scripts/cli.mjs
CREATE agents/skills/test/fixtures/barda-golden/      pages as main builds them
CREATE agents/skills/test/site-kit-case-review-notes.test.ts
CREATE agents/skills/test/site-kit-case-review-page.test.ts   (happy-dom)
CREATE agents/skills/test/e2e/case-review-page.e2e.test.ts    (Chromium)
CREATE agents/skills/test/fixtures/case-review-page.csv
MODIFY agents/skills/test/canary-barda.test.ts, canary-barda-sites.test.ts
MODIFY agents/skills/test/site-kit-rules.test.ts, lib-portability.test.ts
MODIFY agents/skills/vitest.config.ts                 comment only
RENAME .github/workflows/cry-e2e.yml → browser-e2e.yml
MODIFY .github/required-checks.json, .github/workflows/site-deploy.yml (comment)
MODIFY harness.config.json                            entryPoints, both arrays
MODIFY .prettierignore                                the golden pages
MODIFY agents/skills/claude-code/canary-barda/SKILL.md
MODIFY docs/wiki/QA-Site.md, docs/wiki/For-Manual-Testers.md, CHANGELOG.md
MODIFY docs/changes/case-review/proposal.md, docs/roadmap.md
```

Each new `.js` file stays under 250 lines, each function under 40 lines and 8
branches, so the performance check has room for review fixes. Task 14 runs
`harness check-perf` and the plan is not done while it reports a case-review
file.

## Tasks

Every task: write the test, watch it fail, write the code, watch it pass, run
`npx prettier --write` on the changed files, `npm run -s typecheck` and the
**whole** `npm test` in `agents/skills/`, `harness validate` from the root, then
commit. Tests run with `npx vitest run <file>` from `agents/skills/`.

**A task that adds a kit file also counts and lints it in the same commit**, so
no commit leaves the suite red: the kit's `.js` count in
`site-kit-rules.test.ts` (28 now), barda's file count in `canary-barda.test.ts`
(`2 + 26 + PANEL_TAGS.length` now) and its comment, and for a `case-review-*.js`
file the `KNOWN_BROWSER` list in `lib-portability.test.ts`. From task 5 on, each
task also runs `harness check-perf` and `harness check-entropy` and stops if
either reports a case-review file.

### Task 1: Pin today's pages (criterion 17)

**Depends on:** none | **Files:** `test/fixtures/barda-golden/`,
`test/canary-barda.test.ts`, `.prettierignore`

Before any code changes, build two sites with `main`'s barda:
`--feed test/fixtures/contracts/site.optional-fields.valid.json`, and `--sites`
over a list with one site, `{ slug: 'demo', title: 'Demo shop' }`, fed by the
same feed, as `canary-barda-sites.test.ts` builds it. Copy their `index.html`
files into `test/fixtures/barda-golden/{feed,sites}/` with a one-off command,
keeping the directory shape, and add `agents/skills/test/fixtures/barda-golden/`
to `.prettierignore` so the format hook cannot rewrite them. Add a test that
builds both again and expects:

- every `index.html` to equal its golden copy byte for byte;
- the files outside `kit/` to be exactly the golden list.

It passes now. From task 4 on it proves the option changes no page and adds no
file for a build that does not ask for it. The kit itself grows (truth 5).

Commit: `test(barda): pin the pages a build writes today (#1884)`

### Task 2: Counts and notes, as words (`case-review/notes.js`)

**Depends on:** none | **Files:** `lib/site-kit/case-review/notes.js`,
`test/site-kit-case-review-notes.test.ts`, the two count tests

No browser globals: the existing rule-file lint picks it up because it is in
`case-review/`, and it runs in Node.

```js
// notes -- what the page says about a review, in words (#1884 phase 3).
// No browser globals, so it is tested in plain Node beside the rules.

import { reviewCases } from './review.js';

export const CHECKS = 6;
const SETUP = new Set(['no-steps', 'blank-step', 'no-final-expected']);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * `written` (with any draft already in its place) first, then the file's
 * cases, reviewed together so duplicates across them are found (P9). A file
 * with no expected column loses only its own no-final-expected notes.
 */
export function reviewAll(written, file) {
  const cases = [...written, ...(file?.cases ?? [])];
  const { reviewed, advice } = reviewCases(cases);
  const fromFile = (a) => a.cases[0] >= written.length;
  const kept = file?.withoutExpected
    ? advice.filter((a) => !(a.rule === 'no-final-expected' && fromFile(a)))
    : advice;
  return { reviewed, advice: kept };
}

/**
 * While the case at `draft` is still being written, its notes about what it
 * lacks wait for "Add case" (C12). Every other note stays. No draft, no change.
 */
export const draftAdvice = (advice, draft) =>
  advice.filter(
    (a) => !(a.cases.length === 1 && a.cases[0] === draft && SETUP.has(a.rule)),
  );

/** Counts before notes (C8): "42 cases reviewed, 3 rows couldn't be read." */
export function countsLine(reviewed, unread = 0) {
  const counted = `${plural(reviewed, 'case')} reviewed`;
  if (unread === 0) return `${counted}.`;
  return `${counted}, ${plural(unread, 'row')} couldn't be read.`;
}

/**
 * The counts, and when there is nothing to list, why that is not a pass.
 * Zero cases is never "no problems".
 */
export function summaryLine(reviewed, unread, notes) {
  if (reviewed === 0)
    return 'Nothing was reviewed. Write a case or open a file.';
  const counts = countsLine(reviewed, unread);
  if (notes > 0) return counts;
  return (
    `${counts} No notes from ${CHECKS} checks. ` +
    'Cases reworded to say the same thing are not looked for.'
  );
}

/**
 * The label reviewCases uses in its notes ("Case 2", "Row 14"), then the ID
 * and title, so "Same title as case 2" can be traced to a heading.
 */
export function caseName(c, i) {
  const label = c.row == null ? `Case ${i + 1}` : `Row ${c.row}`;
  const named = [c.id?.trim(), c.title?.trim()].filter(Boolean).join(' ');
  return named ? `${label} · ${named}` : label;
}

/** Notes grouped under the case reviewCases files them under (P10), in order. */
export function byCase(cases, advice) {
  const groups = new Map();
  for (const a of advice) {
    const at = a.cases[1] ?? a.cases[0];
    if (!groups.has(at))
      groups.set(at, { at, name: caseName(cases[at], at), notes: [] });
    groups.get(at).notes.push(a.message);
  }
  return [...groups.values()];
}

/** One line when the file has no expected-result column (C10). */
export const withoutExpectedLine = (name) =>
  `${name} has no expected-result column, so missing results are not noted.`;
```

Tests, each a separate `it`:

- `reviewAll([], null)` → `{ reviewed: 0, advice: [] }`, and
  `summaryLine(0, 0, 0)` starts "Nothing was reviewed".
- A written case and a file case titled "Log in" **with different steps** → one
  `same-title` note whose `cases` are `[0, 1]`.
- A file with `withoutExpected: true` whose case has no expected result → no
  `no-final-expected` note; a written case with no expected result in the same
  call → one.
- `draftAdvice(advice, 0)` drops the draft's `no-steps`, `blank-step` and
  `no-final-expected`, keeps its `filler-expected` and its `same-title`, and
  keeps every note about case 1 (criterion 16). `draftAdvice(advice, undefined)`
  returns all of them.
- `countsLine(1)` → "1 case reviewed."; `countsLine(42, 3)` → "42 cases
  reviewed, 3 rows couldn't be read."; `countsLine(2, 1)` says "1 row".
- `summaryLine(42, 0, 0)` is exactly "42 cases reviewed. No notes from 6 checks.
  Cases reworded to say the same thing are not looked for." (criterion 20);
  `summaryLine(42, 3, 0)` keeps the unread clause; `summaryLine(42, 0, 5)` is
  the counts alone.
- `CHECKS` equals the number of members of the `Rule` union in `review.d.mts`,
  read from the file, so a seventh rule fails this test.
- `caseName` gives "Case 3 · ABC-1 Log in" for `{id:' ABC-1 ', title:'Log in'}`
  at index 2, "Row 14 · ABC-2" for `{id:'ABC-2', title:'', row: 14}`, and "Case
  1" for `{title:''}`. The label matches `reviewCases`' own names for the same
  cases, compared in the test.
- `byCase` puts a same-case note for `[0, 3]` under 3, keeps advice order, and
  makes one group per case.

Counts: kit `.js` 28 → 29, barda `2 + 26` → `2 + 27`.

Commit: `feat(case-review): say what a review found, in words (#1884)`

### Task 3: The review page's HTML (`page.mjs`)

**Depends on:** 1 | **Files:** `canary-barda/scripts/page.mjs`,
`test/canary-barda.test.ts`

`shell` takes `kit = 'kit/'` and `nav = ''`; every `kit/` in it becomes
`${kit}`. The default arguments leave today's output unchanged (task 1 proves
it). New exports:

```js
export const REVIEW_SLUG = 'case-review';

const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
  "font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";

/** The link every page gets when the build has a review page (P12). */
export const reviewLink = (up = '') =>
  `\n        <nav><a href="${up}${REVIEW_SLUG}/">Review cases</a></nav>`;

/** case-review/index.html: its own policy, the top kit, and a way back. */
export const reviewPage = () =>
  shell({
    title: 'Review cases',
    meta: `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    script: 'case-review-page.js',
    kit: '../kit/',
    lead: 'Write a case or open a CSV file. Nothing you write or open leaves this computer.',
    body: '      <div id="case-review"><p>The review did not load: the script in kit/ could not run. Serve this directory over http(s); a file:// page cannot load it.</p></div>',
    back: '\n        <nav><a href="../">Back to the site</a></nav>',
  });
```

`page` and `pickerPage` take `review = ''`, appended after `back`. Tests: the
review page holds the policy exactly, loads `../kit/case-review-page.js`, has no
inline script or style and no `on…=` attribute (the existing check for `page()`
is reused), and `page({ ..., review: reviewLink('../') })` links to
`../case-review/`.

Commit: `feat(barda): write the review page's HTML (#1884)`

### Task 4: `--case-review` (criteria 17 and 18)

Split by behaviour, so each commit has a test that passes on its own.

**4a. The page and its links.** **Depends on:** 1, 3 | **Files:**
`scripts/cli.mjs`, `scripts/jobs.mjs`, `scripts/build.mjs`

- `cli.mjs`: `'--case-review': 'caseReview'` in `booleans`; usage gains
  `[--case-review]` and one line saying what it adds.
- `jobs.mjs`: passes `{ caseReview }` to `buildSite` / `buildSites`; `built`
  ends `, a review page` when set.
- `build.mjs`: `writeReview(out)` writes `case-review/index.html` only (the kit
  is already at `out/kit/`). `pageFiles` gains `case-review` when set, so a
  failed build removes it. Site pages get `review: reviewLink(up)`, with `up`
  `''` for `--feed` and the picker and `'../'` for each site under `--sites`.

Tests: the golden test still passes; `--feed … --case-review` writes
`case-review/index.html`, the top page links to it, and there is one more file;
`--sites … --case-review` links from the picker and from every site.

Commit: `feat(barda): add --case-review (#1884)`

**4b. The reserved slug.** **Depends on:** 4a | **Files:** `scripts/sites.mjs`,
`scripts/jobs.mjs`, `test/canary-barda-sites.test.ts`

`entryProblem(entry, seen, reserved)` refuses
`slug "case-review" is taken by the review page` only when `reserved` holds it;
`readSites(file, { caseReview })` passes it, and `sitesJob` passes `caseReview`
on. The error prints with the existing per-site prefix, like every other bad
entry.

Tests: a list with slug `case-review` and the option exits 1, names the slug,
and leaves `--out` empty (criterion 18); the same list without the option
builds.

Commit:
`feat(barda): reserve the review page's slug only when it is built (#1884)`

### Task 5: Opening a file (`case-review-file.js`)

**Depends on:** 2 | **Files:** `lib/site-kit/case-review-file.js`,
`test/site-kit-case-review-page.test.ts`, `test/lib-portability.test.ts`

The first `case-review-*.js` file. In the same commit, the rule-file lint at
`lib-portability.test.ts:147` changes from `f.includes('case-review')` to
``f.startsWith(`site-kit${path.sep}case-review${path.sep}`)``. Without that the
page's files would be linted as rule files and fail on `document`. A test
asserts that `case-review-file.js` is linted with browser globals and
`case-review/notes.js` without them.

```js
// file -- a chosen file to text, refusing what is too big to read (#1884).

import { el } from './panel.js';

const MAX_BYTES = 20 * 1000 * 1000; // 20 MB, as the spec says

/** Strict UTF-8, else Windows-1252, and whether it fell back. */
function decode(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, fallback: false };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      fallback: true,
    };
  }
}

/** {name, source, fallback} or {problem}; never reads a file over the limit. */
export async function openFile(file) {
  if (file.size > MAX_BYTES)
    return {
      problem: `${file.name} is over 20 MB. Split it and open each part.`,
    };
  const { text, fallback } = decode(new Uint8Array(await file.arrayBuffer()));
  return { name: file.name, source: text, fallback };
}

/** A labelled file input. Choosing the same file again still counts. */
export function fileControl(onFile) {
  const input = el('input', {
    type: 'file',
    accept: '.csv,text/csv',
    id: 'case-file',
  });
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (file) onFile(file);
  });
  return el(
    'p',
    {},
    el('label', { for: 'case-file' }, 'Open a CSV file '),
    input,
  );
}
```

Tests (happy-dom, `new File([...])`): UTF-8 with a BOM reads with
`fallback: false`; Windows-1252 "café" (byte `0xE9`) reads with
`fallback: true`; a 20,000,001-byte `File` gets the problem without
`arrayBuffer` being called (spy); choosing a file calls `onFile` once and
empties the input.

Counts: 29 → 30 and `2 + 27` → `2 + 28`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): open a CSV file in the page (#1884)`

### Task 6: Columns and layout (`case-review-choices.js`)

**Depends on:** 5 | **Files:** `lib/site-kit/case-review-choices.js`, the page
test

`choicesForm(read, onChoose)` takes the result of `readCases`: for
`{headers, columns, missing}` it shows one `<select>` per field (title, steps,
expected, ID, step number, whole-case result), each listing the headers plus
"Not in this file" (title and steps cannot pick that). For a full read it shows
the layout as two radio buttons and the first three cases as read, each as its
title and numbered steps, through `el()`. Every change calls
`onChoose({ columns, layout })`, which the page passes back to `readCases`.

Tests: a file with no recognisable title column shows the selects with "Title"
marked required, and choosing column 2 calls `onChoose` with
`columns.title === 2`; the radio for the other layout calls it with that layout;
the preview shows three cases when there are five; header text such as
`<b>x</b>` shows as text.

Counts: 30 → 31 and `2 + 28` → `2 + 29`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): let the person correct columns and layout (#1884)`

### Task 7: Writing a case (`case-review-form.js`)

**Depends on:** 2 | **Files:** `lib/site-kit/case-review-form.js`, the page
test, the count tests

`caseForm({ onAdd, onLeave })` returns `{ node, edit(case, at), clear() }`. To
stay under the function limits it is built from small helpers:

- `field(label, name)`: a labelled `<input>`;
- `stepRow(step, onRemove)`: the action and expected fields and a "Remove step"
  button;
- `readDraft(form)`: the fields as a `Case`, steps with both fields blank left
  out;
- `isEmpty(case)`: no title, no ID and no step text.

A `focusout` inside the form calls `onLeave(readDraft(form))`. "Add case" calls
`onAdd(readDraft(form), at)` and clears.
`writtenList(cases, { onEdit, onRemove })` lists written cases by `caseName`,
each with Edit and Remove buttons. Every control is a `<button type="button">`
or a labelled input, so the keyboard reaches them in order with no `tabindex` of
ours.

Tests: typing a title and leaving the field calls `onLeave` with that title and
no steps; "Add step" twice makes two step rows and "Remove step" one; "Add case"
calls `onAdd` once and empties the form; Edit fills the form and passes its
index to `onAdd`; Remove calls `onRemove` with the index; every input has a
`<label>`; `isEmpty` is true for a form left blank.

Counts: 31 → 32 and `2 + 29` → `2 + 30`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): write and edit cases in the page (#1884)`

### Task 8: The advice (`case-review-advice.js`)

**Depends on:** 2 | **Files:** `lib/site-kit/case-review-advice.js`, the page
test, the count tests

`adviceArea()` returns `{ node, show(view) }`. `node` holds two parts made once
and kept:

- a `<p role="status" aria-live="polite">` with **only** the summary line, so a
  screen reader hears one sentence per change (as `panel.js` does);
- a sibling `<div>` with the extra lines (Windows-1252, no expected column,
  unread rows with their numbers and reasons) and the groups, through
  `limited(groups, 'cases', render)`. Each group is a heading with its name and
  a list of notes. If the "Show more" `<details>` was open, it stays open after
  `show`.

`show({ summary, extra, groups })` sets the text through `el()` only.

Tests: the live region is the same node after two `show` calls and holds only
the summary (criterion 15); twelve groups show ten and "Show 2 more of 12
cases"; an open `<details>` is still open after `show`; a note
`<img src=x onerror=…>` is a text node and no `img` exists (14); a view with
zero cases shows "Nothing was reviewed" in the live region (20).

Counts: 32 → 33 and `2 + 30` → `2 + 31`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): show advice in a live region (#1884)`

### Task 9: Download (`case-review-download.js`)

**Depends on:** 2 | **Files:** `lib/site-kit/case-review-download.js`, the page
test, the count tests

```js
// download -- the written cases as a CSV file, made in the page (P11).

import { writeCases } from './case-review/cases.js';
import { el } from './panel.js';

/**
 * A link that saves `cases()` as CSV. The address is made on each click, so a
 * second click works, and the one before is released.
 */
export function downloadLink(cases, onSaved) {
  let href = null;
  const link = el('a', { href: '#', download: 'cases.csv' });
  link.addEventListener('click', () => {
    if (href) URL.revokeObjectURL(href);
    href = URL.createObjectURL(
      new Blob([writeCases(cases())], { type: 'text/csv' }),
    );
    link.href = href;
    onSaved();
  });
  const n = () => cases().length;
  const label = () => `Download ${n()} written case${n() === 1 ? '' : 's'}`;
  return { node: link, refresh: () => (link.textContent = label()) };
}
```

The page keeps one link and calls `refresh` instead of making a new one.

Tests: after a click the blob's text equals `writeCases(cases())`; two clicks
call `onSaved` twice and revoke the first address once; the label says "1
written case" and "2 written cases".

Counts: 33 → 34 and `2 + 31` → `2 + 32`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): download written cases as CSV (#1884)`

### Task 10: The page (`case-review-page.js`)

**Depends on:** 5–9 | **Files:** `lib/site-kit/case-review-page.js`, the page
test, the count tests

Holds `{ written, draft, editing, file, problem, saved }` and one `render()`:

- `listed()` is `written` with the draft in place: at `written[editing]` while
  editing, else appended, and left out when `isEmpty(draft)` (so a blank form is
  never "1 case reviewed"). The draft's index in that list is what `draftAdvice`
  receives.
- `render()` runs `reviewAll(listed(), file)` then `draftAdvice`, builds the
  summary with `summaryLine(reviewed, file?.unread.length ?? 0, notes)`, and
  calls `advice.show`. A file problem, the Windows-1252 line and
  `withoutExpectedLine` go in `extra`, **above** the notes, so written cases
  keep their advice.
- `onLeave(draft)` sets the draft and renders (criterion 19).
- `onAdd(case, at)` puts it in `written` (replacing `written[at]` when editing),
  clears the draft, sets `saved = false`, refreshes the download link, renders.
- `onRemove(at)` removes it and renders.
- `onFile(file)` → `openFile` → `readCases(source)`; `onChoose(choices)` →
  `readCases(source, choices)`. Either shows the choices form while columns are
  missing, else the cases and their layout.
- `beforeunload`: when `written.length > 0 && !saved`, `preventDefault()` and
  `returnValue = ''` (criterion 21).
- `export function mount(root)` builds the page into `root`. The module calls it
  itself only when `document.getElementById('case-review')` exists, so a test
  can import it first and mount later.

Tests (happy-dom, a page built by the real CLI as in
`canary-barda-render.test.ts`, then `mount`):

- leaving a title that matches a file case shows the same-title note before "Add
  case" (19);
- a draft with no steps shows no `no-steps` note until "Add case" (16);
- editing a written case and leaving a field gives no "Same as" note against its
  own old copy;
- leaving a blank form keeps "Nothing was reviewed";
- `beforeunload` is cancelled after "Add case", and not after the download link
  is clicked or the last written case is removed;
- a Windows-1252 file shows its line; a file with no expected column shows
  `withoutExpectedLine` once and no `no-final-expected` notes; unread rows are
  listed with their numbers;
- a file whose title column is not recognised shows the choices, and choosing it
  shows the cases;
- an unclosed quote shows "A quote that opens on row 2 never closes. Nothing was
  reviewed." above the written cases' notes.

Counts: 34 → 35 and `2 + 32` → `2 + 33`; `KNOWN_BROWSER` gains the file.

Commit: `feat(case-review): put the review page together (#1884)`

### Task 11: Entry point, styles and a safety check

**Depends on:** 10 | **Files:** `harness.config.json`, `lib/site-kit/page.css`,
`test/site-kit-rules.test.ts`

- `harness.config.json`: `case-review-page.js` in both `entryPoints` arrays. It
  is loaded by HTML, so nothing imports it. `notes.js` is imported by the page
  and needs no entry.
- `page.css`: the form, steps and advice, using only `tokens.css` properties
  (the existing no-color-literal test covers it), with `overflow-wrap: anywhere`
  on case text and no fixed widths, for 390px.
- `site-kit-rules.test.ts`: no `case-review*.js` file uses `innerHTML`,
  `outerHTML`, `insertAdjacentHTML`, `document.write`, `fetch`,
  `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `localStorage`,
  `sessionStorage`, `indexedDB` or `document.cookie`.

Commit:
`chore(site-kit): style the review page and forbid what could leak (#1884)`

### Task 12: The real-browser test (criteria 13, 14, 15, 19, 21)

**Depends on:** 4b, 11 | **Files:** see 12a and 12b

**12a. Rename the suite.** **Files:** `.github/workflows/browser-e2e.yml`,
`.github/required-checks.json`, comments in `site-deploy.yml` and
`vitest.config.ts`

`git mv .github/workflows/cry-e2e.yml .github/workflows/browser-e2e.yml`;
`name: browser-e2e`; job `browser-e2e (real Chromium)`; the concurrency group
and its own path entry follow. Paths add `agents/skills/lib/site-kit/**`,
`agents/skills/claude-code/canary-barda/**` and
`agents/skills/test/fixtures/case-review-page.csv`. The env names
(`CANARY_CRY_E2E`, `CRY_E2E_PROJECT`) stay, so nothing else moves. In
`required-checks.json` the entry's `check` and `workflow` follow, and its reason
gains one sentence: the suite also covers the review page, and is still
path-filtered for the same reason.

The cost: a PR that only touches a panel now also runs canary-cry's browser
cases, about three minutes, on a check that is not required.

Commit: `ci: rename the real-browser suite to browser-e2e (#1884)`

**12b. The test.** **Files:** `test/e2e/case-review-page.e2e.test.ts`,
`test/fixtures/case-review-page.csv`

The test builds a site with `--case-review` under `node_modules/`, serves it
from a small `http` server on port 0 that logs every path it serves, and loads
Playwright with `createRequire` from `CRY_E2E_PROJECT` as the canary-cry test
does. At 390 × 844, using the keyboard for everything (the file input through
Playwright's `filechooser` event):

- waits for `load` and `document.fonts.ready` after the page has used all three
  font faces, then clears the request log;
- writes a case, opens `case-review-page.csv` (three cases, one row per step),
  switches the layout, edits and removes a case, opens "Show more", and clicks
  download;
- expects no request in Playwright's log, none in the server's log, and
  `page.evaluate(() => fetch('/x').then(() => 'sent', () => 'refused'))` to be
  `'refused'` (13);
- writes a case titled `<img src=x onerror="window.ran=1">`, expects the text
  shown and `window.ran` undefined (14);
- expects `scrollWidth <= 390`, including with a 300-character title that has no
  spaces (15);
- types "works as expected" in an expected field, presses Tab, and expects the
  note in the live region before "Add case" (19);
- expects `document.cookie`, `localStorage.length` and `sessionStorage.length`
  to be empty;
- adds a case, then `page.close({ runBeforeUnload: true })` and expects a
  `beforeunload` dialog (21).

Commit: `test(case-review): check the page in Chromium (#1884)`

### Task 13: Docs and the spec

**Depends on:** 10 | **Files:** `canary-barda/SKILL.md`, `docs/wiki/QA-Site.md`,
`docs/wiki/For-Manual-Testers.md`, `CHANGELOG.md`,
`docs/changes/case-review/proposal.md`, `docs/roadmap.md` (split: 13a docs, 13b
spec and roadmap)

13a. SKILL.md: the option, `case-review/index.html`, the reserved slug, and that
the page sends nothing. QA-Site.md: a "Reviewing manual cases" section (it stays
in phase 3 because #1879 has merged). For-Manual-Testers.md: how to write or
open cases, each of the six notes with one example and what to add, and what the
page does not check. CHANGELOG: one entry under Unreleased.

13b. The spec's file layout, the page section and the decisions table gain
P7–P12; the "If that is still open at phase 3" note goes. The roadmap row points
at this plan. Markdownlint from the repo root.

Commits: `docs(case-review): document the review page (#1884)`,
`docs(case-review): record phase 3's decisions in the spec (#1884)`

### Task 14: Check and open the pull request

**Depends on:** all

- Gates: `agents/skills` typecheck, format and tests; `ts/` build, typecheck,
  format and tests; `npm/` tests; `harness validate`.
- `harness check-perf` reports no file under `lib/site-kit/case-review` or
  `case-review-*.js`, and `harness check-entropy` (as CI runs it) adds nothing.
- The browser test runs locally with `CANARY_CRY_E2E=1` and `CRY_E2E_PROJECT`
  pointing at a scratch project with Playwright 1.65.0.
- Deliberate breaks, as in phases 1 and 2, in a scratch copy: drop the policy
  meta, render a note with `innerHTML`, skip `draftAdvice`, keep the
  `beforeunload` after download, drop the slug check. Each must be caught.
- A review of the diff by a reviewer who has not seen this plan, then the
  findings fixed with tests.
- The PR body says what phase 4 still needs, and the docs say that clicking
  download counts as saved even if the save dialog is then cancelled. Merge once
  all 13 required checks pass and the branch is up to date with `main`.

## After this phase, before phase 4

[checkpoint:human-action] The maintainer opens a real export in the page on
their own computer and says which notes were wrong or noisy. That file is never
committed or sent anywhere. Noisy rules are tuned before phase 4 turns the page
on in the public site.

## Uncertainties

- [ASSUMPTION] Chromium's `beforeunload` dialog fires under Playwright when the
  page has had a user gesture. Typing the case is that gesture. If not, task 12b
  presses a key on the page first.
- [ASSUMPTION] A `blob:` download is not reported as a request by Playwright. If
  it is, task 12b allows that one `blob:` URL by name, and nothing else.
- [ASSUMPTION] happy-dom supports `File.arrayBuffer`, `TextDecoder` with
  `windows-1252`, and `URL.createObjectURL`. If one is missing, that test moves
  to task 12b.
- [DEFERRABLE] Exact page wording beyond the spec's sentences; settled in
  review.

## If something goes wrong

Every task is one commit, so a bad task is reverted alone. Nothing here changes
the rules or the reader, so phases 1 and 2 keep working. The page only exists in
builds that pass `--case-review`, and canary's own site does not until phase 4.
