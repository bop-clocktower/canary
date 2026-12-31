# An edit that vanished

## The app

[Anti-Kragle](https://github.com/ahhrealmonster/anti-kragle) is a LEGO
collection tracker that we build in our own time. You add your sets, note which
parts are missing, and your collection syncs through the cloud.

## The problem

Every edit is saved with the time it was made, down to the millisecond. When the
app and the cloud disagree, the newer time wins, and a tie goes to the cloud.

Two edits made in the same millisecond got the same time. If the cloud already
had the first one, the second was a tie, so the app threw it away.

There was a test for this, and it passed:

```ts
it('bumps updatedAt on every upsert', () => {
  const before = existingItem.updatedAt;
  const result = upsertOwnedItem([existingItem], {
    ...existingItem,
    notes: 'x',
  });
  expect(result[0].updatedAt).not.toBe(before);
});
```

`existingItem` is sample data dated January 2024. Any edit made today has a
different time from that, so the test could never catch two edits that tie. All
255 tests were green.

## How Canary helped

We ran Canary's test audit in Claude Code. It read the test beside the code it
was meant to protect, and reported that the test compared the new time with the
wrong thing.

This took a model reading the code. Canary's fixed rules, the ones behind
`canary check`, don't catch this one.

## The outcome

The app now gives every edit a later time than the one before it. The test
compares each edit with the previous edit, and a second test makes 50 edits in a
row and expects 50 different times.

We ran the same 2,000 pairs of quick edits on the code before and after the fix:

| Version        | Second edit lost |
| -------------- | ---------------- |
| Before the fix | 1,999 of 2,000   |
| After the fix  | 0 of 2,000       |

The fix covers edits on one device. Two devices can still save in the same
millisecond, and the cloud still wins that tie.

[See the pull request](https://github.com/ahhrealmonster/anti-kragle/pull/21).
