# A bug that only shows up at New Year

## The app

[Anti-Kragle](https://github.com/ahhrealmonster/anti-kragle), our LEGO
collection tracker, fills its catalog from a public list of sets. A script reads
the list and skips any set with a release year in the future.

## The problem

The script asked the computer it ran on what year it was. Around New Year that
depends on where the computer is. For about 25 hours, one machine would accept a
set and another would skip the same set as "from the future".

The test asked the same clock the same question, so the two always agreed:

```ts
it('returns null for year in the future', () => {
  const futureYear = String(new Date().getFullYear() + 1);
  expect(mapSetRow({ ...baseRow, year: futureYear }, themeMap)).toBeNull();
});
```

## How Canary helped

Canary flags tests that read the real clock. This is `canary check` on the
script and its tests as they were before the fix:

```text
$ canary check scripts --only time-dep

scripts/seed-catalog.test.ts:55  const futureYear = String(new Date().getFullYear() + 1);
  Problem: This reads the real clock, so the date and time can change the result.
  Why it matters: It can fail at midnight, when the clocks change or on a leap day.
  What to do: Use a fixed time: freeze the clock, or pass a set date to the code.

1 new finding in 2 test files.
```

It points at the test. Reading that line next to the script is what shows the
bug in the script.

## The outcome

The script now uses UTC, so every machine gets the same year. The test uses UTC
too, and a new one checks that a set from the current year is still accepted.

The tests still read the real clock on purpose, because the cutoff moves every
year. Canary keeps flagging them until someone adds a comment with the reason,
as described in [Check a pull request](../guides/check.md#what-it-checks).

[See the pull request](https://github.com/ahhrealmonster/anti-kragle/pull/21).
