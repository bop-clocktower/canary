# Plan: Manual case review, phase 1 — the rules

**Date:** 2026-12-20 | **Spec:** `docs/changes/case-review/proposal.md` |
**Issue:** #1884 | **Tasks:** 9 | **Integration Tier:** medium

## Goal

Any JavaScript program can import `reviewCases` and get advice on missing steps,
missing or filler expected results, and duplicates, with similar-case matching
that has been measured on pairs it was not tuned on.

## Read this first: the matching will probably miss its targets

The three rule modules, the type file and their three test files ran in a
scratch folder outside the repo before they were put in this plan: 78 tests
passed and they typecheck. The other snippets (the labelled-pairs test, the
export and portability tests) have not been run. The trial also scored eight
invented pairs, and plain word overlap did not separate them:

| Pair                                                            | Really a duplicate? | Score |
| --------------------------------------------------------------- | ------------------- | ----- |
| Refund a paid order / Refund an order that was paid, same steps | Yes                 | 1.00  |
| Add item to cart / Adding an item to the cart                   | Yes                 | 0.62  |
| Reset password by email / Password reset through email          | Yes                 | 0.36  |
| Refund a paid order / Refund for paid orders, steps reworded    | Yes                 | 0.29  |
| Log in as admin / Log in as viewer                              | No                  | 0.83  |
| Refund a paid order / Refund a shipped order                    | No                  | 0.82  |
| Add item to cart / Remove item from cart                        | No                  | 0.54  |
| Upload a 5 MB file / Upload a 50 MB file                        | No                  | 0.54  |

Eight pairs prove nothing, and one person wrote both the pairs and the code. But
it is enough reason to measure before building on it. So the measurement is task
4 of 9, and the work stops there if it misses.

## Outcome of task 4 (2026-12-20)

**Both targets were missed on the tuning half**, so the work stopped and the
maintainer chose option A: flag only the same case or the same title. The
numbers are in the spec under "Why not similar wording". The held-out half was
not scored: no cutoff was worth testing, and it can still judge a later attempt.

What that changed from the text below:

- `similar.js` groups by identical case and by title. The score, the cutoff and
  the word-overlap tests are gone.
- The rule is `same-title`, not `similar-case`, and its note starts "Same title
  as".
- Truth 7 became: none of the 30 lookalikes gets a duplicate note.
- The speed question is closed: 5,000 cases take about 0.2 seconds.

The code blocks in tasks 2, 4 and 5 are the plan as approved. The repository has
the final version.

## Observable truths

1. When the last step's result is "TBD", "-" or "N/A" and the case has no result
   of its own, the case shall get exactly one note. (Criteria 1, 2)
2. When two similar cases differ only in admin and viewer, the note shall read
   "Only difference: admin / viewer." (Criterion 3)
3. When ten cases resemble the first, the review shall give one note. (4)
4. "Enter -5" and "Enter 5" shall never be the same case. (1)
5. `case-review/*.js` shall lint with no browser or Node globals declared. (5)
6. A program that installs the packed package shall import
   `canary-test-cli/case-review` and call `reviewCases`. (5)
7. On the 30 held-out pairs, matching shall find at least 12 of 15 duplicates,
   and at most 1 in 10 of its notes shall be wrong. (6)
8. If given `null`, `{}` or a case with no steps list, `reviewCases` shall not
   throw.

## Uncertainties

- [BLOCKING, resolved by task 4] Whether word overlap can meet truth 7.
- [ASSUMPTION] The labelled pairs look enough like real cases. The maintainer's
  real export after phase 3 is the check on this.
- [DEFERRABLE, phase 2] Speed. In the trial, 5,000 generated cases with no
  duplicates took 6.9 seconds against a two-second target. Phase 2 either adds a
  word index to `findGroups` or lowers the limit (criterion 12).

## File map

```text
CREATE agents/skills/lib/site-kit/case-review/wording.js
CREATE agents/skills/lib/site-kit/case-review/similar.js
CREATE agents/skills/lib/site-kit/case-review/review.js
CREATE agents/skills/lib/site-kit/case-review/review.d.mts
CREATE agents/skills/test/site-kit-case-review-wording.test.ts
CREATE agents/skills/test/site-kit-case-review-similar.test.ts
CREATE agents/skills/test/site-kit-case-review-pairs.test.ts
CREATE agents/skills/test/site-kit-case-review.test.ts
CREATE agents/skills/test/fixtures/case-review-pairs.json
CREATE docs/knowledge/decisions/0054-case-review-local-advisory-one-rule-set.md
MODIFY agents/skills/test/lib-portability.test.ts
MODIFY npm/package.json
MODIFY npm/scripts/__tests__/exports.test.js
MODIFY harness.config.json
MODIFY docs/knowledge/decisions/README.md
MODIFY docs/changes/case-review/proposal.md
MODIFY docs/roadmap.md
MODIFY AGENTS.md
MODIFY CHANGELOG.md
```

The type file is `.d.mts` because the package build leaves out `.d.ts` files
(`npm/scripts/build-engine.mjs`, `shipSkillFile`).

## Skeleton

1. Reading text and matching cases (tasks 1–2)
2. The labelled pairs, the cutoff, and the stop point (tasks 3–4)
3. The rules and the package export (tasks 5–6)
4. The decision record, docs and gates (tasks 7–9)

## Tasks

Run test commands from `agents/skills` unless a task says otherwise. "Check"
means: `npx prettier --check` on the new files, then `npm run typecheck`, both
from `agents/skills`, then `harness validate` from the root.

### Task 1: Read text — tidying, filler and word sets

**Depends on:** none | **Files:** `lib/site-kit/case-review/wording.js`,
`test/site-kit-case-review-wording.test.ts`

1. Create `test/site-kit-case-review-wording.test.ts`:

   ```ts
   // How case review reads text (#1884): tidying, filler and word sets.
   import { describe, expect, it } from 'vitest';
   import {
     isFiller,
     isNothing,
     repeatsAction,
     tidy,
     wordSet,
   } from '../lib/site-kit/case-review/wording.js';

   describe('tidy', () => {
     it.each([
       ['Refund  an ORDER.', 'refund an order'],
       ['“Save” (twice)!', 'save twice'],
       ['ＯＫ', 'ok'],
       [undefined, ''],
       [42, ''],
     ])('%j reads as %j', (raw, read) => {
       expect(tidy(raw)).toBe(read);
     });

     it.each([
       ['-5', '5'],
       ['<10', '10'],
       ['1.5', '15'],
       ['.5', '5'],
       ['50%', '50'],
     ])('keeps %j apart from %j', (a, b) => {
       expect(tidy(a)).not.toBe(tidy(b));
     });
   });

   describe('isFiller', () => {
     it.each([
       'works',
       'Works as expected.',
       'OK',
       'TBD',
       'Same as above',
       'todo',
     ])('flags %j', (said) => expect(isFiller(said)).toBe(true));

     it.each([
       'Page works offline and shows saved orders',
       'Success message appears',
       'Order status changes to Refunded',
       '',
     ])('leaves %j alone', (said) => expect(isFiller(said)).toBe(false));
   });

   describe('isNothing', () => {
     it.each(['N/A', 'n/a.', 'None', '-', '—', '???'])(
       '%j says nothing',
       (said) => expect(isNothing(said)).toBe(true),
     );

     it.each(['', '0', 'None of the orders show', '注文'])(
       '%j is not a placeholder',
       (said) => expect(isNothing(said)).toBe(false),
     );
   });

   describe('wordSet', () => {
     it('reads click, clicks and clicked as one word', () => {
       expect([...wordSet('click clicks clicked clicking').values()]).toEqual([
         'click',
       ]);
     });

     it('keeps numbers and negations, and drops small words', () => {
       expect([...wordSet('The order is not over 5').values()]).toEqual([
         'order',
         'not',
         'over',
         '5',
       ]);
     });

     it('keeps on and off apart', () => {
       expect([...wordSet('Turn on').values()]).toContain('on');
     });
   });

   describe('repeatsAction', () => {
     it.each([
       ['Click Save', 'Save is clicked'],
       ['Type the code', 'Code typed'],
     ])('%j -> %j adds nothing', (action, expected) =>
       expect(repeatsAction(action, expected)).toBe(true),
     );

     it.each([
       ['Open the login page', 'Login page opens'],
       ['Click Save', 'Save is not clicked'],
       ['Click Save', 'The saved order shows'],
       ['Click Save', ''],
       ['', 'Save is clicked'],
     ])('%j -> %j is left alone', (action, expected) =>
       expect(repeatsAction(action, expected)).toBe(false),
     );
   });
   ```

2. Run `npx vitest run test/site-kit-case-review-wording.test.ts`. It fails: the
   module does not exist.
3. Create `lib/site-kit/case-review/wording.js`:

   ```js
   // wording -- how case review reads text: tidying, filler and word sets.
   //
   // ES builtins only. Other programs import these rules, so nothing here may
   // assume a browser or Node.

   /** A string, trimmed; anything else is blank. */
   export const text = (v) => (typeof v === 'string' ? v.trim() : '');

   const LEADING = /^(?:[,;:!?"'()[\]{}]|\.(?!\d))+/;
   const TRAILING = /[.,;:!?"'()[\]{}]+$/;

   /**
    * Lower-case words without sentence punctuation at their ends. Signs that
    * carry meaning stay: "-5" is not "5", "<10" is not "10", ".5" is not "5".
    */
   const words = (v) =>
     text(v)
       .normalize('NFKC')
       .toLowerCase()
       .replace(/[\u2018\u2019]/g, "'")
       .replace(/[\u201c\u201d]/g, '"')
       .split(/\s+/)
       .map((w) => w.replace(LEADING, '').replace(TRAILING, ''))
       .filter(Boolean);

   export const tidy = (v) => words(v).join(' ');

   /** Phrases that say a step worked, not what to look for. Whole text only. */
   const FILLER = new Set([
     'works',
     'works as expected',
     'as expected',
     'works fine',
     'ok',
     'okay',
     'pass',
     'passes',
     'passed',
     'success',
     'successful',
     'fine',
     'good',
     'correct',
     'done',
     'yes',
     'tbd',
     'tbc',
     'todo',
     'same as above',
     'see above',
   ]);

   const NOTHING = new Set(['n/a', 'na', 'none']);

   export const isFiller = (v) => FILLER.has(tidy(v));

   /** "N/A", "none" or no letter or digit at all: the same as a blank cell. */
   export const isNothing = (v) =>
     text(v) !== '' && (NOTHING.has(tidy(v)) || !/[\p{L}\p{N}]/u.test(v));

   // "on" is not here: "turn on" and "turn off" are different cases. Neither are
   // negations, which reverse what a case tests.
   const STOP = new Set(
     (
       'a an and are as at be been by for i in is it its of or that the then ' +
       'this to was were with you your'
     ).split(' '),
   );

   /** Trims simple English endings, so click, clicks and clicked are one word. */
   function stem(word) {
     if (!/^[a-z']+$/.test(word)) return word;
     let s = word.replace(/ies$/, 'y');
     const cut = s.replace(/(?:ing|(?<!e)ed|es|(?<!s)s)$/, '');
     if (cut.length >= 3 && /[aeiouy]/.test(cut)) s = cut;
     return s.replace(/e$/, '').replace(/([^aeiou])\1$/, '$1');
   }

   /** The meaningful words of several texts: stem -> the word as first written. */
   export function wordSet(...texts) {
     const found = new Map();
     for (const w of texts.flatMap(words)) {
       const s = stem(w);
       if (!STOP.has(w) && !found.has(s)) found.set(s, w);
     }
     return found;
   }

   const INPUT_VERBS = new Set([
     'click',
     'press',
     'tap',
     'type',
     'enter',
     'select',
   ]);

   /** "Click Save" -> "Save is clicked": true when the result adds nothing. */
   export function repeatsAction(action, expected) {
     if (!INPUT_VERBS.has(words(action)[0])) return false;
     const did = wordSet(action);
     const saw = [...wordSet(expected).keys()];
     return saw.length > 0 && saw.every((s) => did.has(s));
   }
   ```

4. Run the test again: it passes. Check.
5. Commit:
   `feat(case-review): read case text — tidying, filler, word sets (#1884)`

### Task 2: Find the same and similar cases

**Depends on:** Task 1 | **Files:** `lib/site-kit/case-review/similar.js`,
`test/site-kit-case-review-similar.test.ts`

1. Create `test/site-kit-case-review-similar.test.ts`:

   ```ts
   // Which cases are the same, or close enough to show together (#1884).
   import { describe, expect, it } from 'vitest';
   import {
     difference,
     findGroups,
     profile,
     reordered,
     resembles,
     score,
   } from '../lib/site-kit/case-review/similar.js';

   const step = (action: string, expected = '') => ({ action, expected });
   const make = (title: string, steps = [step('')], expected = '') =>
     profile({ title, steps, expected });

   describe('score', () => {
     it.each([
       ['red green', 'red green', 1],
       ['red green', 'red blue', 1 / 3],
       ['red', 'blue', 0],
       ['', '', 0],
     ])('%j against %j is %d', (a, b, want) => {
       expect(score(make(a).words, make(b).words)).toBeCloseTo(want);
     });
   });

   describe('resembles', () => {
     it('compares short cases by title only', () => {
       expect(resembles(make('Sort orders'), make('Orders sort'), 0.1)).toBe(
         false,
       );
       expect(resembles(make('Sort orders'), make('sort orders.'), 1)).toBe(
         true,
       );
     });

     it('counts a score equal to the cutoff', () => {
       const [a, b] = [
         make('red green blue pink'),
         make('red green blue gold'),
       ];
       expect(resembles(a, b, 0.6)).toBe(true);
       expect(resembles(a, b, 0.61)).toBe(false);
     });

     it('does not match two untitled cases on their missing titles', () => {
       const a = make('', [step('Open orders')]);
       expect(resembles(a, make('', [step('Delete profile')]))).toBe(false);
     });
   });

   describe('findGroups', () => {
     it('groups exact repeats, and lets the first stand for them', () => {
       const groups = findGroups([
         make('Refund an order'),
         make('refund an order.'),
         make('Refund an order', [step('Open it')]),
       ]);
       expect(groups.same).toEqual([[0, 1]]);
       expect(groups.similar).toEqual([[0, 2]]);
     });

     it('never calls -5 and 5 the same case', () => {
       const groups = findGroups([make('Enter -5'), make('Enter 5')]);
       expect(groups).toEqual({ same: [], similar: [] });
     });

     it('does not chain: each case must match the first of its group', () => {
       const words = (from: number) =>
         Array.from({ length: 20 }, (_, i) => `w${from + i}`).join(' ');
       // 0~1 and 1~2 share 18 of 22 words; 0 and 2 share only 16 of 24.
       const groups = findGroups([
         make(words(0)),
         make(words(2)),
         make(words(4)),
       ]);
       expect(groups.similar).toEqual([[0, 1]]);
     });

     it('does not call two empty cases the same', () => {
       expect(findGroups([make(''), make('')]).same).toEqual([]);
     });
   });

   describe('difference and reordered', () => {
     it('names the words as they were written', () => {
       const [a, b] = [make('Log in as admins'), make('Log in as viewers')];
       expect(difference(a, b)).toEqual({
         first: ['admins'],
         other: ['viewers'],
       });
     });

     it('knows the same words in another order', () => {
       expect(reordered(make('Save then close'), make('Close then save'))).toBe(
         true,
       );
       expect(reordered(make('Save'), make('Saves'))).toBe(false);
     });
   });
   ```

2. Run `npx vitest run test/site-kit-case-review-similar.test.ts`. It fails: the
   module does not exist.
3. Create `lib/site-kit/case-review/similar.js`:

   ```js
   // similar -- which cases are the same, or close enough to look at together.

   import { text, tidy, wordSet } from './wording.js';

   /** Share of words two cases have in common before they count as similar. */
   export const CUTOFF = 0.8;

   /** Below this many words, one word decides the score: compare titles only. */
   const MIN_WORDS = 4;

   const parts = (c) => [
     c.title,
     ...c.steps.flatMap((s) => [s.action, s.expected]),
     c.expected,
   ];

   /** One case, read once: `key` is equal only for the same case. */
   export function profile(c) {
     const all = parts(c);
     return {
       blank: all.every((t) => text(t) === ''),
       key: JSON.stringify(all.map(tidy)),
       title: tidy(c.title),
       words: wordSet(...all),
       sorted: tidy(all.map(text).join(' ')).split(' ').sort().join(' '),
     };
   }

   /** Shared words over distinct words, 0 to 1. */
   export function score(a, b) {
     let shared = 0;
     for (const w of a.keys()) if (b.has(w)) shared += 1;
     const distinct = a.size + b.size - shared;
     return distinct === 0 ? 0 : shared / distinct;
   }

   /** True when two profiles are worth showing side by side. */
   export function resembles(a, b, cutoff = CUTOFF) {
     if (a.title !== '' && a.title === b.title) return true;
     const [small, large] = [a.words.size, b.words.size].sort((x, y) => x - y);
     if (small < MIN_WORDS || small / large < cutoff) return false;
     return score(a.words, b.words) >= cutoff;
   }

   /**
    * Groups of positions; each later case joins the first group whose FIRST case
    * it matches, so a chain of likenesses cannot join unrelated cases.
    */
   function groupBy(positions, matches) {
     const groups = [];
     for (const i of positions) {
       const home = groups.find(([head]) => matches(head, i));
       if (home) home.push(i);
       else groups.push([i]);
     }
     return groups;
   }

   /** {same, similar}: groups of two or more. A repeat stands behind its first. */
   export function findGroups(profiles) {
     const byKey = new Map();
     profiles.forEach((p, i) => {
       if (p.blank) return;
       byKey.set(p.key, [...(byKey.get(p.key) ?? []), i]);
     });
     const same = [...byKey.values()];
     const similar = groupBy(
       same.map(([first]) => first),
       (a, b) => resembles(profiles[a], profiles[b]),
     );
     const many = (g) => g.length > 1;
     return { same: same.filter(many), similar: similar.filter(many) };
   }

   /** True when only the order of the words differs. */
   export const reordered = (a, b) => a.sorted === b.sorted;

   /** The words only one of two profiles has, as they were written. */
   export function difference(a, b) {
     const only = (x, y) => [...x].filter(([s]) => !y.has(s)).map(([, w]) => w);
     return { first: only(a.words, b.words), other: only(b.words, a.words) };
   }
   ```

4. Run the test again: it passes. Check.
5. Commit: `feat(case-review): group the same and similar cases (#1884)`

### Task 3: Write the labelled pairs, before tuning anything

**Depends on:** none | **Files:** `test/fixtures/case-review-pairs.json`

The pairs must not be shaped by the matching code. Give this task to a fresh
agent with only the table and format below, not this plan's code or scores.

1. Create `test/fixtures/case-review-pairs.json`: 60 pairs about an invented
   birdhouse shop, ten of each type. In each type, the first five are `tune` and
   the last five `held-out`. Cases have two to seven steps.

   | Kind        | Type              | What the pair is                                           |
   | ----------- | ----------------- | ---------------------------------------------------------- |
   | `duplicate` | `title-reworded`  | Same test; title reworded, steps nearly the same           |
   | `duplicate` | `fully-reworded`  | Same test; title and steps written by another person       |
   | `duplicate` | `split-steps`     | Same test; one splits into more steps what the other joins |
   | `lookalike` | `role-or-data`    | Same steps for a different role, status or product         |
   | `lookalike` | `opposite-action` | Add / remove, turn on / off, allow / refuse                |
   | `lookalike` | `boundary`        | Same steps with a different number, size or limit          |

   ```json
   [
     {
       "kind": "lookalike",
       "type": "role-or-data",
       "half": "tune",
       "a": {
         "title": "Log in as admin",
         "steps": [
           { "action": "Open the login page" },
           { "action": "Click Log in", "expected": "The dashboard shows" }
         ]
       },
       "b": {
         "title": "Log in as viewer",
         "steps": [
           { "action": "Open the login page" },
           { "action": "Click Log in", "expected": "The dashboard shows" }
         ]
       }
     }
   ]
   ```

2. Check the count:
   `node -e "const p=require('./test/fixtures/case-review-pairs.json');console.log(p.length)"`
   prints 60.
3. Commit before running task 4, so the history shows the pairs came first:
   `test(case-review): add 60 labelled case pairs (#1884)`

### Task 4: Choose the cutoff, then measure it once

**Depends on:** Tasks 2, 3 | **Files:** `lib/site-kit/case-review/similar.js`,
`test/site-kit-case-review-pairs.test.ts`,
`docs/changes/case-review/proposal.md`

1. Save this as `sweep.mjs` in `agents/skills`. Do not commit it:

   ```js
   import fs from 'node:fs';
   import { profile, resembles } from './lib/site-kit/case-review/similar.js';
   const half = process.argv[2];
   const pairs = JSON.parse(
     fs.readFileSync('test/fixtures/case-review-pairs.json', 'utf8'),
   ).filter((p) => p.half === half);
   const total = pairs.filter((p) => p.kind === 'duplicate').length;
   for (let c = 0.3; c < 0.96; c += 0.05) {
     const hit = pairs.filter((p) => resembles(profile(p.a), profile(p.b), c));
     const found = hit.filter((p) => p.kind === 'duplicate').length;
     console.log(
       c.toFixed(2),
       `found ${found}/${total}`,
       `wrong ${hit.length - found}/${hit.length}`,
     );
   }
   ```

2. Run `node sweep.mjs tune`. Choose the cutoff that finds the most duplicates
   with at most 1 in 10 notes wrong. If none does, choose the one with the
   fewest wrong notes that still finds something. Set `CUTOFF` to it.
3. Create `test/site-kit-case-review-pairs.test.ts`:

   ```ts
   // How well similar cases are told from lookalikes (#1884, criterion 6).
   import { readFileSync } from 'node:fs';
   import path from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';
   import { profile, resembles } from '../lib/site-kit/case-review/similar.js';

   type Pair = {
     kind: 'duplicate' | 'lookalike';
     type: string;
     half: 'tune' | 'held-out';
     a: { title: string; steps: object[]; expected?: string };
     b: { title: string; steps: object[]; expected?: string };
   };
   const HERE = path.dirname(fileURLToPath(import.meta.url));
   const PAIRS: Pair[] = JSON.parse(
     readFileSync(path.join(HERE, 'fixtures/case-review-pairs.json'), 'utf8'),
   );
   const flagged = (p: Pair) => resembles(profile(p.a), profile(p.b));
   const pick = (half: string, kind: string) =>
     PAIRS.filter((p) => p.half === half && p.kind === kind);

   describe('the labelled pairs', () => {
     it.each(['tune', 'held-out'])('has 15 of each kind to %s', (half) => {
       expect(pick(half, 'duplicate')).toHaveLength(15);
       expect(pick(half, 'lookalike')).toHaveLength(15);
     });

     it('has five of each type in each half', () => {
       const counts = new Map<string, number>();
       for (const { half, type } of PAIRS)
         counts.set(
           `${half} ${type}`,
           (counts.get(`${half} ${type}`) ?? 0) + 1,
         );
       expect([...counts.values()]).toEqual(Array(12).fill(5));
     });

     it('has no exact match, which would flatter the result', () => {
       const same = PAIRS.filter((p) => profile(p.a).key === profile(p.b).key);
       expect(same).toEqual([]);
     });
   });

   describe('the cutoff, on pairs it was not chosen on', () => {
     const found = pick('held-out', 'duplicate').filter(flagged).length;
     const wrong = pick('held-out', 'lookalike').filter(flagged).length;

     it('finds at least 80% of real duplicates', () => {
       expect(found / 15).toBeGreaterThanOrEqual(0.8);
     });

     it('is wrong in at most 1 in 10 of its notes', () => {
       expect(found + wrong).toBeGreaterThan(0);
       expect(wrong / (found + wrong)).toBeLessThanOrEqual(0.1);
     });
   });
   ```

4. Run `npx vitest run test/site-kit-case-review-pairs.test.ts` once. Do not
   change the cutoff or the pairs after seeing the held-out result.
5. Delete `sweep.mjs`. Write the tune table, the cutoff and the held-out counts
   into the spec's Similarity section.
6. `[checkpoint:decision]` **If either target is missed, stop here** and take
   the numbers to the maintainer with these options. Do not loosen a target.

   |          | A) Flag only near-certain repeats                           | B) Add word rules                                                                           | C) Wait for AI                                 |
   | -------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- |
   | **What** | Exact matches, and matching titles. Word overlap is dropped | Treat click / press and enter / type as one word; treat a one-word swap as a different case | Ship the other rules; similar cases come later |
   | **Gain** | Few wrong notes; simplest                                   | Finds more real duplicates                                                                  | Best at reworded cases                         |
   | **Cost** | Misses reworded duplicates                                  | More rules to maintain, and fresh held-out pairs are needed to measure it                   | No similar-case advice until then              |

   **Recommendation:** A. Its notes can be trusted, and it removes code instead
   of adding it. It would still miss the 80% target, so choosing it means the
   maintainer changes that target in the spec.

7. If both targets are met: check, then commit
   `feat(case-review): set the similarity cutoff from labelled pairs (#1884)`

### Task 5: Review cases

**Depends on:** Task 4 | **Files:** `lib/site-kit/case-review/review.js`,
`lib/site-kit/case-review/review.d.mts`, `test/site-kit-case-review.test.ts`

1. Create `lib/site-kit/case-review/review.d.mts`:

   ```ts
   // Types of `canary-test-cli/case-review`.

   export interface Step {
     action: string;
     expected?: string;
   }

   export interface Case {
     id?: string;
     title: string;
     steps: Step[];
     /** An expected result for the whole case. */
     expected?: string;
     /** The spreadsheet row the case starts on; notes use it as the name. */
     row?: number;
   }

   export type Rule =
     | 'no-steps'
     | 'blank-step'
     | 'no-final-expected'
     | 'filler-expected'
     | 'same-case'
     | 'similar-case';

   export interface Advice {
     rule: Rule;
     /** Positions in the input. In a group, the first is the reference. */
     cases: number[];
     /** 1-based. */
     step?: number;
     message: string;
     /** Similar cases only: one entry per case after the first. */
     differs?: { first: string[]; other: string[] }[];
   }

   /** Advice on manual test cases. Never a verdict, and never a score. */
   export function reviewCases(
     cases: Case[],
     options?: { withoutExpected?: boolean },
   ): { reviewed: number; advice: Advice[] };
   ```

2. Create `test/site-kit-case-review.test.ts`:

   ```ts
   // Advice on manual test cases (#1884, spec criteria 1-5).
   import { describe, expect, it } from 'vitest';
   import type {
     Case,
     reviewCases as Published,
   } from '../lib/site-kit/case-review/review.d.mts';
   import { reviewCases as review } from '../lib/site-kit/case-review/review.js';

   // Typechecks only while the published types match the code.
   const reviewCases: typeof Published = review;

   type Pair = string | [string, string];
   const make = (title: string, steps: Pair[], expected?: string): Case => ({
     title,
     expected,
     steps: steps.map((s) =>
       typeof s === 'string' ? { action: s } : { action: s[0], expected: s[1] },
     ),
   });
   const notes = (c: Case, options = {}) =>
     reviewCases([c], options).advice.map(({ rule, step }) => [rule, step]);
   const said = (...cases: Case[]) =>
     reviewCases(cases).advice.map((a) => a.message);

   const REFUNDED = 'Order status changes to Refunded';

   describe('steps', () => {
     it.each([
       ['no steps', []],
       ['only blank steps', [['', ' ']]],
     ] as [string, Pair[]][])('%s gets one note', (_, steps) => {
       expect(notes(make('Refund', steps))).toEqual([['no-steps', undefined]]);
     });

     it('names a step with a result and no action', () => {
       const c = make('Refund', [
         'Open',
         ['', 'Order shows'],
         ['Pay', REFUNDED],
       ]);
       expect(notes(c)).toEqual([['blank-step', 2]]);
       expect(said(c)).toEqual([
         'Step 2 has an expected result but no action.',
       ]);
     });
   });

   describe('the final expected result', () => {
     it.each([
       ['blank setup steps', make('R', ['Open', ['Refund', REFUNDED]])],
       ['a result for the whole case', make('R', ['Open', 'Refund'], REFUNDED)],
       [
         'N/A on a setup step',
         make('R', [
           ['Open', 'N/A'],
           ['Refund', REFUNDED],
         ]),
       ],
       ['a trailing blank step', make('R', [['Refund', REFUNDED], ''])],
     ])('is satisfied by %s', (_, c) => expect(notes(c)).toEqual([]));

     it('is missing when the last step is blank, whatever came before', () => {
       const c = make('R', [['Open', 'Order shows'], 'Refund']);
       expect(notes(c)).toEqual([['no-final-expected', 2]]);
       expect(said(c)).toEqual(['Ends without saying what should happen.']);
     });

     it('is not asked for when the source had no such column', () => {
       const c = make('R', ['Open', 'Refund']);
       expect(notes(c, { withoutExpected: true })).toEqual([]);
     });
   });

   describe('filler', () => {
     it.each(['TBD', 'works', '-', 'N/A'])(
       '%j on the last step gets one note, not two',
       (result) => {
         const c = make('R', ['Open', ['Refund', result]]);
         expect(notes(c)).toEqual([['filler-expected', 2]]);
         expect(said(c)).toEqual([
           `Step 2: "${result}" doesn't say what to look for.`,
         ]);
       },
     );

     it('is noted on a setup step when it marks unfinished work', () => {
       const c = make('R', [
         ['Open', 'TBD'],
         ['Refund', REFUNDED],
       ]);
       expect(notes(c)).toEqual([['filler-expected', 1]]);
     });

     it('is noted once when both the step and the case say N/A', () => {
       expect(notes(make('R', [['Refund', 'n/a']], 'N/A'))).toEqual([
         ['filler-expected', 1],
       ]);
     });

     it('is noted on a result for the whole case', () => {
       expect(said(make('R', ['Refund'], 'works'))).toEqual([
         'Expected result: "works" doesn\'t say what to look for.',
       ]);
     });

     it('includes a result that only repeats the step', () => {
       expect(said(make('R', [['Click Save', 'Save is clicked']]))).toEqual([
         'Step 1: "Save is clicked" only repeats the step. Say what the tester should see.',
       ]);
     });
   });

   const login = (who: string, row?: number) => ({
     ...make(`Log in as ${who}`, [
       'Open the login page',
       `Enter the ${who} name and password`,
       ['Click Log in', 'The dashboard shows'],
     ]),
     row,
   });

   describe('duplicates', () => {
     it('names the row of the same case', () => {
       const c = { ...make('Refund', [['Refund', REFUNDED]]), row: 14 };
       expect(said(c, { ...c, title: 'refund.', row: 20 })).toEqual([
         'Same as row 14.',
       ]);
     });

     it('says what differs when the titles match', () => {
       const [a] = reviewCases([
         make('Refund', [['Open admin', REFUNDED]]),
         make('Refund', [['Open viewer', REFUNDED]]),
       ]).advice;
       expect(a.message).toBe(
         'Looks similar to case 1. Only difference: admin / viewer.',
       );
       expect(a.differs).toEqual([{ first: ['admin'], other: ['viewer'] }]);
     });

     it('lists at most five words a side', () => {
       const [a] = said(
         make('Refund', [['one two three four five six seven', REFUNDED]]),
         make('Refund', [['eight', REFUNDED]]),
       );
       expect(a).toContain('one, two, three, four, five and 2 more / eight.');
     });

     it('says when only the order differs', () => {
       expect(
         said(
           make('R', ['Save', 'Close', ['Refund', REFUNDED]]),
           make('R', ['Close', 'Save', ['Refund', REFUNDED]]),
         ),
       ).toEqual(['Looks similar to case 1. Same words in a different order.']);
     });

     it('gives a group of eleven one note', () => {
       const cases = Array.from({ length: 11 }, (_, i) =>
         make('Refund', [[`Open order ${i}`, REFUNDED]]),
       );
       const { advice } = reviewCases(cases);
       expect(advice).toHaveLength(1);
       expect(advice[0].cases).toHaveLength(11);
       expect(advice[0].message).toBe(
         'Case 2, case 3, case 4, case 5, case 6 and 5 more look similar to case 1.',
       );
     });
   });

   describe('reviewCases', () => {
     it('counts what it read, and returns nothing for nothing', () => {
       expect(reviewCases([])).toEqual({ reviewed: 0, advice: [] });
       expect(reviewCases([login('admin')])).toEqual({
         reviewed: 1,
         advice: [],
       });
     });

     it('reads whatever it is given without throwing', () => {
       const junk = [null, {}, { title: 4, steps: 'x' }, { steps: [null] }];
       const { reviewed, advice } = reviewCases(junk as unknown as Case[]);
       expect(reviewed).toBe(4);
       expect(advice.map((a) => a.rule)).toEqual(Array(4).fill('no-steps'));
     });

     it('orders advice by case, then by step', () => {
       const { advice } = reviewCases([
         make('A', [['', 'TBD'], 'Refund']),
         make('B', []),
         make('A', ['Refund']),
       ]);
       expect(advice.map((a) => [a.rule, a.cases, a.step])).toEqual([
         ['blank-step', [0], 1],
         ['filler-expected', [0], 1],
         ['no-final-expected', [0], 2],
         ['no-steps', [1], undefined],
         ['no-final-expected', [2], 1],
         ['similar-case', [0, 2], undefined],
       ]);
     });
   });
   ```

3. Run `npx vitest run test/site-kit-case-review.test.ts`. It fails: the module
   does not exist.
4. Create `lib/site-kit/case-review/review.js`:

   ```js
   // review -- advice on manual test cases, for a person to act on or ignore.
   //
   // The one entry point other programs call (`canary-test-cli/case-review`).
   // Advice only: no score and no verdict (ADR 0054). Every note names its case
   // and step and says what is missing.

   import { isFiller, isNothing, repeatsAction, text } from './wording.js';
   import { difference, findGroups, profile, reordered } from './similar.js';

   /** A case with every field present; only a string counts as text. */
   const complete = (c) => ({
     row: c?.row,
     title: text(c?.title),
     expected: text(c?.expected),
     steps: (Array.isArray(c?.steps) ? c.steps : []).map((s) => ({
       action: text(s?.action),
       expected: text(s?.expected),
     })),
   });

   const vague = (said) => `"${said}" doesn't say what to look for.`;

   /** The note an expected result earns on its own, or null. */
   function resultNote(step, n) {
     if (isFiller(step.expected)) return `Step ${n}: ${vague(step.expected)}`;
     if (repeatsAction(step.action, step.expected))
       return `Step ${n}: "${step.expected}" only repeats the step. Say what the tester should see.`;
     return null;
   }

   function stepNotes(steps) {
     return steps.flatMap((s, i) => {
       const n = i + 1;
       const notes = [];
       if (s.expected && !s.action)
         notes.push({
           rule: 'blank-step',
           step: n,
           message: `Step ${n} has an expected result but no action.`,
         });
       const message = resultNote(s, n);
       if (message) notes.push({ rule: 'filler-expected', step: n, message });
       return notes;
     });
   }

   /** How the case ends: the one place an expected result is needed (C4, C9). */
   function endNotes({ steps, expected }, last, withoutExpected) {
     const end = steps[last].expected;
     if (isFiller(expected) || (isNothing(expected) && !end))
       return [
         {
           rule: 'filler-expected',
           message: `Expected result: ${vague(expected)}`,
         },
       ];
     if (expected && !isNothing(expected)) return [];
     if (isNothing(end))
       return [
         {
           rule: 'filler-expected',
           step: last + 1,
           message: `Step ${last + 1}: ${vague(end)}`,
         },
       ];
     if (end || withoutExpected) return [];
     return [
       {
         rule: 'no-final-expected',
         step: last + 1,
         message: 'Ends without saying what should happen.',
       },
     ];
   }

   function caseNotes(c, withoutExpected) {
     const last = c.steps.reduce(
       (at, s, i) => (s.action || s.expected ? i : at),
       -1,
     );
     if (last === -1)
       return [
         {
           rule: 'no-steps',
           message: 'No steps. Add what the tester should do.',
         },
       ];
     return [...stepNotes(c.steps), ...endNotes(c, last, withoutExpected)];
   }

   const MAX_LISTED = 5;

   /** Up to five of them, then how many were left out. */
   function listed(items) {
     if (items.length === 0) return 'nothing';
     const more = items.length - MAX_LISTED;
     const shown = items.slice(0, MAX_LISTED).join(', ');
     return more > 0 ? `${shown} and ${more} more` : shown;
   }

   function differenceText({ first, other }, sameWords) {
     if (sameWords) return 'Same words in a different order.';
     if (first.length + other.length === 0)
       return 'Only small wording differences.';
     const label =
       first.length <= 1 && other.length <= 1
         ? 'Only difference'
         : 'Differences';
     return `${label}: ${listed(first)} / ${listed(other)}.`;
   }

   const capital = (s) => s[0].toUpperCase() + s.slice(1);

   const WORDING = {
     'same-case': { one: 'Same as', many: 'are the same as' },
     'similar-case': { one: 'Looks similar to', many: 'look similar to' },
   };

   /** One note for a whole group, filed under its second case. */
   function groupNote(rule, group, nameOf, profiles) {
     const [first, ...others] = group;
     const { one, many } = WORDING[rule];
     const alike = rule === 'similar-case';
     const pair = others.length === 1;
     const said = pair
       ? `${one} ${nameOf(first)}.`
       : `${capital(listed(others.map(nameOf)))} ${many} ${nameOf(first)}.`;
     if (!alike) return { rule, cases: group, message: said };
     const head = profiles[first];
     const differs = others.map((i) => difference(head, profiles[i]));
     const how = pair
       ? ` ${differenceText(differs[0], reordered(head, profiles[others[0]]))}`
       : '';
     return { rule, cases: group, differs, message: said + how };
   }

   /**
    * Reviews cases. Never throws on an incomplete case: that is what it is for.
    * `withoutExpected` says the source had no expected results at all, so their
    * absence is not worth a note per case.
    */
   export function reviewCases(cases, { withoutExpected = false } = {}) {
     const read = cases.map(complete);
     const profiles = read.map(profile);
     const nameOf = (i) =>
       read[i].row === undefined ? `case ${i + 1}` : `row ${read[i].row}`;
     const { same, similar } = findGroups(profiles);
     const grouped = (rule, groups) =>
       groups.map((g) => groupNote(rule, g, nameOf, profiles));
     const advice = [
       ...read.flatMap((c, i) =>
         caseNotes(c, withoutExpected).map((n) => ({ ...n, cases: [i] })),
       ),
       ...grouped('same-case', same),
       ...grouped('similar-case', similar),
     ];
     const stepOf = ({ step }) => step ?? Number.MAX_SAFE_INTEGER;
     const filedUnder = ({ cases: at }) => at[1] ?? at[0];
     return {
       reviewed: cases.length,
       advice: advice.sort(
         (a, b) => filedUnder(a) - filedUnder(b) || stepOf(a) - stepOf(b),
       ),
     };
   }
   ```

5. Run the test again: it passes. Check.
6. Commit:
   `feat(case-review): advice on steps, expected results and duplicates (#1884)`

### Task 6: Export the rules, and keep them portable

**Depends on:** Task 5 | **Files:** `npm/package.json`,
`npm/scripts/__tests__/exports.test.js`, `test/lib-portability.test.ts` |
**Category:** integration

1. Add to the end of `npm/scripts/__tests__/exports.test.js`:

   ```js
   // The package lists its entry points, so a file that is shipped but not listed
   // cannot be imported (#1884).
   test('canary-test-cli/case-review resolves, runs and ships its types', async () => {
     const { reviewCases } = await import('canary-test-cli/case-review');
     const { reviewed, advice } = reviewCases([{ title: 'Refund', steps: [] }]);
     assert.equal(reviewed, 1);
     assert.deepEqual(
       advice.map((a) => a.rule),
       ['no-steps'],
     );
     const { exports } = require('canary-test-cli/package.json');
     const types = require('node:path').join(
       require.resolve('canary-test-cli/package.json'),
       '..',
       exports['./case-review'].types,
     );
     assert.ok(require('node:fs').existsSync(types), types);
   });
   ```

2. From `npm`, run `npm run build && npm test`. The new test fails: not
   exported.
3. In `npm/package.json` `exports`, after `./project-shapes`:

   ```json
   "./case-review": {
     "types": "./agents/skills/lib/site-kit/case-review/review.d.mts",
     "default": "./agents/skills/lib/site-kit/case-review/review.js"
   },
   ```

4. Run step 2 again: it passes.
5. In `agents/skills/test/lib-portability.test.ts`, add the three
   `site-kit/case-review/*.js` files to `KNOWN_BROWSER`, and add this after the
   `browserModules` table:

   ```ts
   // The rules are imported outside the page (#1884), so they get neither
   // browser nor Node globals.
   const rules = browserModules.filter((f) => f.includes('case-review'));

   it('finds the case review rules', () => {
     expect(rules).toHaveLength(3);
   });

   it.each(rules)('%s lints clean with ES builtins only', (rel) => {
     const src = fs.readFileSync(path.join(LIB, rel), 'utf8');
     const strict = [{ ...BROWSER_MODULE[0], languageOptions: base }];
     expect(lint(src, strict, rel)).toEqual([]);
   });
   ```

6. Prove that check works: add `document;` to `wording.js`, run
   `npx vitest run test/lib-portability.test.ts`, see it fail, and undo.
7. From `npm`, prove the packed package works:

   ```bash
   T=$(mktemp -d) && npm pack --pack-destination "$T" && cd "$T" &&
     npm init -y && npm i ./canary-test-cli-*.tgz &&
     node --input-type=module -e "import { reviewCases } from 'canary-test-cli/case-review'; console.log(reviewCases([{ title: 'x', steps: [] }]))"
   ```

8. Check. Commit: `feat(npm): export canary-test-cli/case-review (#1884)`

### Task 7: Record the decision

**Depends on:** Task 4 | **Files:**
`docs/knowledge/decisions/0054-case-review-local-advisory-one-rule-set.md`,
`docs/knowledge/decisions/README.md` | **Category:** integration

1. First confirm 0054 is still free on `origin/main` and in open pull requests.
2. Create the ADR with the same front matter as ADR 0053 and this content:

   ```markdown
   ## Context

   A manual case is often impossible to run: no steps, a last step that says
   "works", or the same case written three times. Two places will want to say
   so: the canary site's review page, and other tools where cases are kept.

   ## Decision

   1. **One rule set.** `lib/site-kit/case-review/` decides what is worth a
      note. Other programs import it as `canary-test-cli/case-review`; they do
      not copy it.
   2. **No globals.** The rules use ES builtins only, so they run in a page, in
      Node, or anywhere else. A test lints them that way.
   3. **Local.** The page reviews cases in the browser. It saves nothing and
      sends nothing.
   4. **Advice only.** No score, no verdict and no exit code (see ADR 0036).
      Every note names the case and step and says what is missing.
   5. **Matching is measured.** A change to how similar cases are found is
      judged on labelled pairs it was not tuned on.

   ## Consequences

   - The page cannot find a duplicate of a case it was not given.
   - A caller that wants to block on advice has to build that itself.
   - Filler phrases and word endings are English. Other languages get only the
     checks that do not depend on them.
   ```

3. Add its row to `docs/knowledge/decisions/README.md`.
4. Run `npx markdownlint-cli` on both, then `harness validate`.
5. Commit:
   `docs(case-review): ADR 0054, local and advisory with one rule set (#1884)`

### Task 8: Register and document it

**Depends on:** Tasks 6, 7 | **Files:** `harness.config.json`, `AGENTS.md`,
`CHANGELOG.md`, `docs/roadmap.md` | **Category:** integration

1. `harness.config.json`: add `agents/skills/lib/site-kit/case-review/review.js`
   after `picker.js` in both `entryPoints` arrays.
2. `AGENTS.md`, after the `site-kit/` entry:

   ```markdown
   - `agents/skills/lib/site-kit/case-review/` (#1884, ADR 0054): the rules for
     reviewing manual test cases, published as `canary-test-cli/case-review`.
     Advice only, ES builtins only. Judge any change to matching on
     `test/fixtures/case-review-pairs.json`, held-out half.
   ```

3. `CHANGELOG.md`, under Unreleased / Added:

   ```markdown
   - **`canary-test-cli/case-review`: advice on manual test cases (#1884).**
     `reviewCases(cases)` notes missing steps, a missing or filler expected
     result, and duplicates. It never scores or blocks. The page that uses it
     comes later.
   ```

4. `docs/roadmap.md`: set the row's `Plan` to this file and its `Status` to
   `in-progress`.
5. Run `harness validate`, `npx markdownlint-cli` on the three Markdown files,
   and from `ts`: `npx vitest run test/roadmap-field-contract.test.ts`.
6. Commit:
   `docs(case-review): register the rules and say where they live (#1884)`

### Task 9: Gates, review and the pull request

**Depends on:** Task 8 | **Files:** none | **Category:** integration

1. Run every gate in full: `npm test`, `npm run typecheck` and
   `npm run format:check` in `agents/skills`; the four gates in `ts`;
   `npm run build && npm test` in `npm`.
2. Compare performance, entropy, architecture and docs coverage with the merge
   base, as CI does. No baseline or ceiling is raised.
3. Ask the two pre-PR questions: what does this make wrong in the docs, and what
   behaviour does nothing test?
4. Open the PR. Write "Part of #1884" and no closing keyword: the issue stays
   open for phases 2–4.
5. Get an independent review, fix what it finds test-first, and merge once every
   required check is green by name.

## Traceability

| Truth | Tasks |
| ----- | ----- |
| 1     | 1, 5  |
| 2, 3  | 2, 5  |
| 4     | 1, 2  |
| 5, 6  | 6     |
| 7     | 3, 4  |
| 8     | 5     |
