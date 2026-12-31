# Choosing what to test

You can't try every input, so the skill is picking the few that are most likely
to find a bug. You may already do most of this. Here's what each approach is
called.

The first two use the same rule: an order can have 1 to 10 of an item.

## Group inputs that behave the same

If 4 works, 5 almost certainly does too. Split the inputs into groups and test
one from each: too few (0), allowed (5) and too many (11).

This is called **equivalence partitioning**.

## Test the edges

Bugs gather where the rule changes, often because someone wrote `<` where they
meant `<=`. Test each side of both limits: 0 and 1, then 10 and 11.

This is called **boundary value analysis**.

## List the combinations

When several conditions decide the result, write them in a table so you don't
miss one.

| Signed in | Has a coupon | What should happen                 |
| --------- | ------------ | ---------------------------------- |
| Yes       | Yes          | Discount applied                   |
| Yes       | No           | Full price                         |
| No        | Yes          | Asked to sign in to use the coupon |
| No        | No           | Full price                         |

This is called a **decision table**.

## Follow the states

Some things move through steps. An order goes from placed to paid to shipped.
Test the moves that are allowed, then try one that isn't, like cancelling an
order that has already shipped.

This is called **state transition testing**.

## Try to break it

Check what happens when things go wrong, not only when they go right:

- Leave a field empty, or paste in something very long.
- Use an emoji, an accent or a name with an apostrophe.
- Click the button twice.
- Go back in the browser halfway through.
- Lose the connection.

This is called **negative testing**. Doing it from experience and instinct is
called **error guessing**.

## Words you'll hear

| Word           | What it means                                                          |
| -------------- | ---------------------------------------------------------------------- |
| Happy path     | The way through when nothing goes wrong                                |
| Edge case      | An unusual input or situation at the limit of what's allowed           |
| Assertion      | The line in a test that says what should be true                       |
| Coverage       | How much of the code ran during the tests, not how well it was checked |
| Flaky test     | A test that passes and fails without the code changing                 |
| False positive | A test that fails when nothing is wrong                                |
| False negative | A test that passes when something is wrong                             |
| Mock           | A stand-in for something real, like a payment service                  |
| Fixture        | The data or setup a test needs before it runs                          |
| Quarantine     | Setting a flaky test aside so it doesn't block everyone                |

## Next

- [Planning and tracking tests](planning-and-tracking-tests.md): plans, runs and
  bug reports.
- [Writing good prompts](../wiki/Writing-Good-Prompts.md): tell Canary which
  cases you want.
- [Rank your riskiest files](critical-areas.md): decide where to start.
- [Check a pull request](check.md): find tests that can't fail.
